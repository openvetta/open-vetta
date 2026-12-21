import { resolve } from "node:path";
import type { Message } from "@vetta/ai";
import type { RuntimeActiveSession } from "@vetta/runtime-core";
import type { WriteClaims } from "@vetta/runtime-node/working-copy";
import { SubagentDispatcher, type SubagentSnapshot, SubagentTypeRegistry, taskPath } from "@vetta/runtime-subagents";
import {
	type CopyContent,
	completeTurn,
	failTurn,
	finishWaiting,
	MAX_WORKERS_PER_SWARM_RANGE,
	type Member,
	type MemberName,
	recordCopyContent,
	recordMemberProgress,
	type SwarmUsage,
	type WorkerKind,
} from "@vetta/runtime-swarm";
import type { SwarmSessionSettings } from "../../profiles/index.js";
import type {
	CodingAgentSandboxScope,
	CodingAgentSwarmAgentProfile,
	CodingAgentSwarmHostPort,
} from "../contracts/index.js";
import { readCodingAgentSessionUsage } from "../subagent/child-handle.js";
import { type CodingAgentChildSessionParent, openCodingAgentChildSession } from "../subagent/child-session.js";
import type { SwarmBrowserProfile } from "./swarm-browser-profiles.js";
import type { SwarmKernelAccess } from "./swarm-kernel-access.js";
import type { CodingAgentSwarmActionResult } from "./swarm-session-extension-contract.js";
import { NO_REPLY_TEXT, RETRY_TEXT } from "./swarm-tool-text.js";
import { createSwarmWorkerToolRegistrations, type SwarmWorkerToolPort } from "./swarm-tools.js";
import { copyOfCommand, type VerifiableCopy } from "./verifier-commands.js";
import { findSwarmWorkerModel, type SwarmWorkerModel } from "./worker-models.js";
import {
	describeMissingAgentProfile,
	SWARM_WORKER_DENIED_TOOL_NAMES,
	type SwarmWorkerWorkspace,
	swarmWorkerProfile,
} from "./worker-profiles.js";
import { createSwarmWorkerToolGate } from "./worker-tool-gate.js";

export interface SwarmCrewOptions {
	readonly kernel: SwarmKernelAccess;
	readonly coordinatorCwd: string;
	readonly settings: SwarmSessionSettings;
	/** The write claims of workers sharing the coordinator's directory, as they stand now. */
	readonly readClaims: () => WriteClaims;
	readonly host?: CodingAgentSwarmHostPort;
	readonly parent: CodingAgentChildSessionParent;
	/** The models this session can use; a worker whose recorded model is gone runs on the coordinator's. */
	readonly readModels: () => readonly SwarmWorkerModel[];
	readonly createId: () => string;
	readonly workerTools: SwarmWorkerToolPort;
	/** Resolves once the worker holds a persistent browser profile until its turn ends. */
	readonly holdBrowserProfile: (
		worker: MemberName,
		profile: SwarmBrowserProfile,
	) => Promise<CodingAgentSwarmActionResult>;
	readonly isDisposed: () => boolean;
}

interface Crew {
	readonly swarmId: string;
	readonly dispatcher: SubagentDispatcher<WorkerKind>;
}

/**
 * The worker sessions of one swarm. Workers are child sessions run by a dispatcher whose turns
 * the kernel starts, so the kernel alone decides who queues and who works; this class opens and
 * stops the sessions and reports what their turns did back to the kernel.
 */
export class SwarmCrew {
	private crew: Crew | undefined;
	private readonly pendingTodos = new Map<MemberName, readonly string[]>();
	private readonly halting = new Map<MemberName, Promise<void>>();
	private readonly standbyWaiters = new Map<MemberName, (() => void)[]>();
	private readonly usageRefresh = new Set<MemberName>();

	constructor(private readonly options: SwarmCrewOptions) {}

	ensure(swarmId: string): void {
		this.ensureCrew(swarmId);
	}

	/** Todos `swarm_spawn` pre-filled, handed to the worker's session when it opens. */
	setInitialTodos(name: MemberName, todos: readonly string[]): void {
		this.pendingTodos.set(name, todos);
	}

	/** Starts or wakes the worker's turn with `text`; a failure counts against its retry budget. */
	run(name: MemberName, text: string): Promise<void> {
		return this.runWorker(name, text).catch((error: unknown) => this.workerFailed(name, error));
	}

	/** Stops a worker now. Workers that stay pause on standby; retired ones are let go for good. */
	halt(name: MemberName): void {
		const crew = this.crew;
		const member = this.state().members.get(name);
		if (!crew || !member || !crew.dispatcher.get(taskNameOf(member))) return;
		const taskName = taskNameOf(member);
		const retiring = member.activity.kind === "retired";
		const previous = this.halting.get(name) ?? Promise.resolve();
		const operation = previous.then(async () => {
			try {
				await crew.dispatcher.suspend(taskName);
				if (retiring) {
					await crew.dispatcher.releaseIdleHandle(taskName);
					crew.dispatcher.interrupt(taskName);
				} else {
					// The interrupted turn reports no copy: measure what it wrote so far.
					await this.remeasureCopy(name);
				}
			} catch (error) {
				this.options.kernel.report(error, `stop swarm worker @${name}`);
			}
		});
		this.halting.set(name, operation);
		void operation.finally(() => {
			if (this.halting.get(name) === operation) this.halting.delete(name);
		});
	}

	/** Waits for the halts in flight, then records every live copy's content as it is now. */
	async measureCopies(): Promise<void> {
		await Promise.all(this.halting.values());
		await this.remeasureCopies();
	}

	/** Resolves once a halt started for the worker has finished. */
	async halted(name: MemberName): Promise<void> {
		await this.halting.get(name);
	}

	/** Resolves once the worker is not running a turn, so its copy holds still. */
	async untilStandby(name: MemberName): Promise<void> {
		const kind = this.state().members.get(name)?.activity.kind;
		if (kind === "working" || kind === "queued") {
			await new Promise<void>((resolve) => {
				const waiters = this.standbyWaiters.get(name) ?? [];
				waiters.push(resolve);
				this.standbyWaiters.set(name, waiters);
			});
		}
		await this.halting.get(name);
	}

	/** Called after every state change: lets go of those waiting for a worker to stand by. */
	stateChanged(): void {
		for (const [name, waiters] of this.standbyWaiters) {
			const kind = this.state().members.get(name)?.activity.kind;
			if (kind === "working" || kind === "queued") continue;
			this.standbyWaiters.delete(name);
			for (const resolve of waiters) resolve();
		}
	}

	/** Queues the user's words into the worker's running turn. */
	async steer(name: MemberName, text: string): Promise<void> {
		const member = this.state().members.get(name);
		if (!member || !this.crew) return;
		await this.crew.dispatcher.steer(taskNameOf(member), text);
	}

	/** After a restart every live worker with a session waits on standby, its session reopened on wake. */
	restore(swarmId: string): void {
		const crew = this.ensureCrew(swarmId);
		const parentSessionId = this.options.parent.readParentSessionId();
		const agents: SubagentSnapshot[] = [];
		for (const member of this.state().members.values()) {
			if (member.activity.kind === "retired" || !member.session) continue;
			const taskName = taskNameOf(member);
			agents.push({
				id: member.session.id,
				taskName,
				path: taskPath(taskName),
				agentType: member.kind,
				status: "standby",
				task: "",
				parentSessionId,
				sessionFile: member.session.file,
				startedAt: member.spawnedAt,
				usage: { ...member.usage },
				generation: 0,
				...(member.unfinishedTurn ? { unfinishedTurn: true } : {}),
			});
		}
		try {
			crew.dispatcher.restore({ agents, delivered: [] });
		} catch (error) {
			this.options.kernel.report(error, "restore swarm workers");
		}
		// Turns cut short by the restart never reported their copies.
		void this.remeasureCopies();
	}

	/** The swarm ended: every worker session goes. */
	end(): void {
		const crew = this.crew;
		this.crew = undefined;
		if (crew)
			void crew.dispatcher.dispose().catch((error) => this.options.kernel.report(error, "dispose swarm workers"));
	}

	async dispose(): Promise<void> {
		for (const waiters of this.standbyWaiters.values()) for (const resolve of waiters) resolve();
		this.standbyWaiters.clear();
		const crew = this.crew;
		this.crew = undefined;
		await crew?.dispatcher.dispose();
	}

	private state() {
		return this.options.kernel.state();
	}

	private apply(decision: Parameters<SwarmKernelAccess["apply"]>[0]): Promise<void> {
		return this.options.kernel.apply(decision);
	}

	private ensureCrew(swarmId: string): Crew {
		if (this.crew?.swarmId === swarmId) return this.crew;
		const previous = this.crew;
		if (previous)
			void previous.dispatcher
				.dispose()
				.catch((error) => this.options.kernel.report(error, "dispose swarm workers"));
		const registry = new SubagentTypeRegistry<WorkerKind>();
		for (const kind of ["general", "readonly", "verifier"] as const) {
			registry.register({ id: kind, label: kind, description: `Swarm ${kind} worker`, profile: kind });
		}
		const dispatcher = new SubagentDispatcher<WorkerKind>({
			parentSessionId: this.options.parent.readParentSessionId(),
			typeRegistry: registry,
			// The kernel decides who runs; the dispatcher never queues on its own.
			maxConcurrent: MAX_WORKERS_PER_SWARM_RANGE.max,
			turnEnd: "standby",
			recovery: "standby",
			formatInitialMessage: (_snapshot, message) => message,
			factory: {
				create: (request) => this.openWorker(request.taskName, "create"),
				reopen: (snapshot) => this.openWorker(snapshot.taskName, "resume", snapshot),
			},
			onTerminal: () => {},
			onTurnEnded: (snapshot) => {
				void this.workerTurnEnded(snapshot).catch((error) =>
					this.options.kernel.report(error, "end a worker turn"),
				);
			},
			onBackgroundSettled: (snapshot) => {
				const name = this.memberOfTask(snapshot.taskName);
				if (name) this.apply(finishWaiting(this.state(), name, this.options.kernel.ctx()));
			},
			onError: (error, operation) => this.options.kernel.report(error, operation),
		});
		this.crew = { swarmId, dispatcher };
		return this.crew;
	}

	private async runWorker(name: MemberName, text: string): Promise<void> {
		const member = this.state().members.get(name);
		const swarm = this.state().swarm;
		if (!member || !swarm || member.activity.kind !== "working") return;
		const crew = this.ensureCrew(swarm.id);
		const taskName = taskNameOf(member);
		const run = crew.dispatcher.get(taskName);
		if (run && run.status !== "completed" && run.status !== "failed" && run.status !== "interrupted") {
			await crew.dispatcher.wake(taskName, { text });
			return;
		}
		if (run) crew.dispatcher.clearFinished();
		await crew.dispatcher.spawn({
			taskName,
			message: text,
			agentType: member.kind,
			...(member.title ? { title: member.title } : {}),
		});
	}

	private async openWorker(taskName: string, operation: "create" | "resume", snapshot?: SubagentSnapshot) {
		const name = this.memberOfTask(taskName);
		const member = name ? this.state().members.get(name) : undefined;
		if (!name || !member) throw new Error(`No swarm worker runs as ${taskName}`);
		const workspace = workspaceOf(member, this.options.coordinatorCwd);
		const model = member.model ? findSwarmWorkerModel(this.options.readModels(), member.model) : undefined;
		const parent: CodingAgentChildSessionParent = model
			? { ...this.options.parent, readModel: () => model }
			: this.options.parent;
		const agentProfile = member.agentProfile ? await this.readAgentProfile(member.agentProfile) : undefined;
		const todos = this.pendingTodos.get(name);
		this.pendingTodos.delete(name);
		const { coordinatorCwd, settings, readClaims } = this.options;
		const claims =
			workspace.kind === "claims"
				? { cwd: coordinatorCwd, allows: (path: string) => readClaims().allows(name, path) }
				: undefined;
		const verifier =
			member.kind === "verifier" ? { cwd: workspace.cwd, readCopies: () => this.verifiableCopies() } : undefined;
		const sandboxScope: CodingAgentSandboxScope = {
			// Under claims the OS lets the worker's commands write only what it claimed, from the next command on.
			...(claims
				? {
						writableRoots: () =>
							readClaims()
								.list()
								.filter((claim) => claim.owner === name)
								.map((claim) => resolve(coordinatorCwd, claim.path)),
					}
				: {}),
			// A verifier's command writes only the copy it runs in; anywhere else, nothing.
			...(verifier
				? {
						writableRoots: ({ command, cwd }) => {
							const copy = copyOfCommand(command, cwd, verifier.readCopies(), { afterPrefix: true });
							return copy ? [copy.cwd] : [];
						},
					}
				: {}),
			...(settings.sandboxReadOnlyPaths?.length ? { readOnlyPaths: settings.sandboxReadOnlyPaths } : {}),
		};
		return await openCodingAgentChildSession(parent, {
			operation,
			requester: { kind: "swarm-worker", name },
			sessionId: operation === "create" ? this.options.createId() : (snapshot?.id ?? this.options.createId()),
			...(snapshot?.sessionFile ? { sessionFile: snapshot.sessionFile } : {}),
			profile: swarmWorkerProfile(
				{ name, kind: member.kind, workspace, executionMode: parent.readParentExecution().mode },
				agentProfile,
			),
			cwd: workspace.cwd,
			todo: {
				...(todos ? { initialItems: todos } : {}),
				onItemsChanged: (items) => this.recordTodos(name, items),
			},
			runtimeTools: createSwarmWorkerToolRegistrations(name, this.options.workerTools, {
				claims: workspace.kind === "claims",
			}),
			backgroundNotifications: "append",
			deniedToolNames: SWARM_WORKER_DENIED_TOOL_NAMES,
			toolInterceptor: createSwarmWorkerToolGate({
				kind: member.kind,
				executionMode: parent.readParentExecution().mode,
				dangerousCommandFlags: settings.dangerousCommandFlags,
				...(claims ? { claims } : {}),
				...(verifier ? { verifier } : {}),
				onBackgroundCommand: () => this.recordBackgroundCommand(name),
				holdBrowserProfile: (profile) => this.options.holdBrowserProfile(name, profile),
			}),
			...(sandboxScope.writableRoots || sandboxScope.readOnlyPaths ? { sandboxScope } : {}),
			onSessionOpened: (session) => this.watchWorker(name, session),
		});
	}

	/** The working copies of the general workers still in the swarm, where a verifier may run anything. */
	private verifiableCopies(): VerifiableCopy[] {
		const copies: VerifiableCopy[] = [];
		for (const member of this.state().members.values()) {
			if (member.activity.kind === "retired" || member.kind !== "general") continue;
			if (member.workingCopy.kind === "copy") copies.push({ worker: member.name, cwd: member.workingCopy.cwd });
		}
		return copies;
	}

	/** Read on every open, so edits to the profile reach the worker's next session. */
	private async readAgentProfile(agentProfileId: string): Promise<CodingAgentSwarmAgentProfile> {
		const profile = await this.options.host?.resolveAgentProfile(agentProfileId);
		if (!profile) throw new Error(describeMissingAgentProfile(agentProfileId));
		return profile;
	}

	/** Records the worker's session and counts its usage toward the coordinator. */
	private watchWorker(name: MemberName, session: RuntimeActiveSession): () => void {
		const stops: (() => void)[] = [];
		const host = this.options.host;
		if (host) {
			stops.push(
				host.reportWorkerSession({
					coordinatorSessionId: this.options.parent.readParentSessionId(),
					workerSessionId: session.sessionId,
					subscribe: (listener) => session.subscribe(listener),
				}),
			);
		}
		stops.push(
			session.subscribe((event) => {
				if (event.type === "usage.update") this.refreshUsage(name, () => session.readMessages());
			}),
		);
		if (session.sessionPath) {
			this.apply(
				recordMemberProgress(
					this.state(),
					{ member: name, session: { id: session.sessionId, file: session.sessionPath } },
					this.options.kernel.ctx(),
				),
			);
		}
		return () => {
			for (const stop of stops) stop();
		};
	}

	/** Usage arrives per model response; one update per tick reaches the kernel and its spend line. */
	private refreshUsage(name: MemberName, readMessages: () => readonly Message[]): void {
		if (this.usageRefresh.has(name)) return;
		this.usageRefresh.add(name);
		queueMicrotask(() => {
			this.usageRefresh.delete(name);
			this.recordUsage(name, readCodingAgentSessionUsage(readMessages()));
		});
	}

	private recordUsage(name: MemberName, usage: SwarmUsage): void {
		const current = this.state().members.get(name)?.usage;
		if (!current || sameUsage(current, usage)) return;
		this.apply(recordMemberProgress(this.state(), { member: name, usage }, this.options.kernel.ctx()));
	}

	/** A background command may run an external agent whose spend the swarm cannot count. */
	private recordBackgroundCommand(name: MemberName): void {
		if (this.state().members.get(name)?.ranBackgroundCommand !== false) return;
		this.apply(
			recordMemberProgress(this.state(), { member: name, ranBackgroundCommand: true }, this.options.kernel.ctx()),
		);
	}

	private recordTodos(name: MemberName, items: readonly { readonly status: string }[]): void {
		const todoProgress =
			items.length > 0
				? { done: items.filter(({ status }) => status === "done").length, total: items.length }
				: null;
		const current = this.state().members.get(name)?.todoProgress ?? null;
		if (JSON.stringify(current) === JSON.stringify(todoProgress)) return;
		this.apply(recordMemberProgress(this.state(), { member: name, todoProgress }, this.options.kernel.ctx()));
	}

	private async workerTurnEnded(snapshot: SubagentSnapshot): Promise<void> {
		const name = this.memberOfTask(snapshot.taskName);
		if (!name) return;
		this.recordUsage(name, snapshot.usage);
		if (snapshot.errorMessage !== undefined) {
			this.workerFailed(name, snapshot.errorMessage);
			return;
		}
		const member = this.state().members.get(name);
		const copy =
			member?.kind === "general" && member.workingCopy.kind === "copy"
				? await this.measureCopy(member.workingCopy.id)
				: undefined;
		const wait = snapshot.standbyReason;
		this.apply(
			completeTurn(
				this.state(),
				{
					participant: name,
					finalText: snapshot.finalText?.trim() || NO_REPLY_TEXT,
					...(wait
						? {
								waiting: {
									kind: "background-command",
									label: wait.label,
									since: wait.since,
									reminded: false,
								},
							}
						: {}),
					...(copy === undefined ? {} : { copy }),
				},
				this.options.kernel.ctx(),
			),
		);
		if (member?.kind === "verifier") await this.remeasureCopies();
	}

	/**
	 * Records every live copy's content as it is now. A verifier may run anything inside the copies it
	 * checks, so they are measured after its reply went out and its verdict does not cover what it
	 * altered itself; after a restart, turns that were cut short never reported their copies.
	 */
	private async remeasureCopies(): Promise<void> {
		for (const name of [...this.state().members.keys()]) await this.remeasureCopy(name);
	}

	private async remeasureCopy(name: MemberName): Promise<void> {
		const member = this.state().members.get(name);
		if (member?.kind !== "general" || member.workingCopy.kind !== "copy" || member.activity.kind === "retired")
			return;
		const content = await this.measureCopy(member.workingCopy.id);
		if (content === undefined) return;
		this.apply(recordCopyContent(this.state(), { member: name, content }, this.options.kernel.ctx()));
	}

	/** A turn failed before or while it ran: spends the worker's retry budget or reports the failure. */
	workerFailed(name: MemberName, error: unknown): void {
		const message = error instanceof Error ? error.message : String(error);
		const decision = failTurn(this.state(), { member: name, message }, this.options.kernel.ctx());
		this.apply(decision);
		const delay = decision.retryAfterMs;
		if (delay === null) return;
		setTimeout(() => {
			if (this.options.isDisposed() || this.state().members.get(name)?.activity.kind !== "working") return;
			this.runWorker(name, RETRY_TEXT).catch((retryError: unknown) => this.workerFailed(name, retryError));
		}, delay).unref?.();
	}

	private async measureCopy(copyId: string): Promise<CopyContent | undefined> {
		try {
			return await this.options.host?.workingCopies.measure(copyId);
		} catch (error) {
			this.options.kernel.report(error, "measure a working copy");
			return undefined;
		}
	}

	private memberOfTask(taskName: string): MemberName | undefined {
		for (const member of this.state().members.values()) if (taskNameOf(member) === taskName) return member.name;
		return undefined;
	}
}

/** Dispatcher task names follow a member's fixed hive slot, unique within one swarm. */
function taskNameOf(member: Member): string {
	return `w${member.hiveSlot}`;
}

function workspaceOf(member: Member, coordinatorCwd: string): SwarmWorkerWorkspace {
	if (member.kind !== "general") return { kind: "shared", cwd: coordinatorCwd };
	return member.workingCopy.kind === "copy"
		? { kind: "copy", cwd: member.workingCopy.cwd }
		: { kind: "claims", cwd: coordinatorCwd };
}

function sameUsage(a: SwarmUsage, b: SwarmUsage): boolean {
	return (["input", "output", "cacheRead", "cacheWrite", "costTotal"] as const).every((key) => a[key] === b[key]);
}
