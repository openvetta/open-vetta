import type { Message } from "@vetta/ai";
import type {
	ConversationDocument,
	RuntimeActiveSession,
	RuntimeDocumentParticipant,
	RuntimeDocumentParticipantContext,
} from "@vetta/runtime-core";
import type { RuntimeToolDefinition, StoredSessionEvent } from "@vetta/runtime-core/kernel";
import { WriteClaims } from "@vetta/runtime-node/working-copy";
import { SubagentDispatcher, type SubagentSnapshot, SubagentTypeRegistry, taskPath } from "@vetta/runtime-subagents";
import {
	type BoardQuery,
	beginTurn,
	checkSpawn,
	checkStuck,
	completeTurn,
	directMessage,
	EMPTY_SWARM_STATE,
	endSwarm,
	failTurn,
	finishWaiting,
	foldSwarmEvents,
	formatCoordinatorDelivery,
	formatWorkerDelivery,
	isCoordinatorReadOnly,
	type LandingOutcome,
	MAX_WORKERS_PER_SWARM_RANGE,
	type Member,
	type MemberName,
	normalizeSwarmLimits,
	type OpenedWorkingCopy,
	type Participant,
	type Post,
	parseMemberName,
	pauseSwarm,
	prepareLanding,
	prepareRemoval,
	queryBoard,
	type RetireDisposition,
	recordDiscardRestored,
	recordLandingOutcome,
	recordLandingUndone,
	recordMemberProgress,
	recoverAfterRestart,
	resumeSwarm,
	retireWorker,
	routePost,
	type SpawnWorkerInput,
	type SwarmContext,
	type SwarmDecision,
	type SwarmState,
	type SwarmUsage,
	spawnWorkers,
	swarmId as toSwarmId,
	unlandedMembers,
	type WorkerKind,
} from "@vetta/runtime-swarm";
import type { SwarmSessionSettings } from "../../profiles/index.js";
import type { CodingAgentSwarmHostPort } from "../contracts/index.js";
import { readCodingAgentSessionUsage } from "../subagent/child-handle.js";
import { type CodingAgentChildSessionParent, openCodingAgentChildSession } from "../subagent/child-session.js";
import { SwarmRecordLog } from "./swarm-records.js";
import type {
	CodingAgentSwarmActionResult,
	CodingAgentSwarmEndChoice,
	CodingAgentSwarmView,
} from "./swarm-session-extension-contract.js";
import {
	boardPageText,
	CONTINUE_TEXT,
	describeError,
	landingText,
	NO_REPLY_TEXT,
	postedText,
	RESUME_TEXT,
	RETRY_TEXT,
	type SpawnedWorker,
	spawnedText,
} from "./swarm-tool-text.js";
import {
	type BoardPostToolInput,
	type BoardReadToolInput,
	createSwarmCoordinatorToolRegistrations,
	createSwarmWorkerToolRegistrations,
	SWARM_RUNNING_COORDINATOR_TOOL_NAMES,
	type SwarmSpawnToolInput,
	type SwarmToolOutcome,
} from "./swarm-tools.js";
import { projectSwarmView, SwarmViewPublisher } from "./swarm-view.js";
import { SWARM_WORKER_DENIED_TOOL_NAMES, type SwarmWorkerWorkspace, swarmWorkerProfile } from "./worker-profiles.js";

export interface CodingAgentSwarmRuntimeOptions {
	readonly coordinatorCwd: string;
	readonly settings: SwarmSessionSettings;
	/** Working copies, usage records and browser profiles; without it general workers use write claims. */
	readonly host?: CodingAgentSwarmHostPort;
	/** What a worker session inherits from the coordinator session. */
	readonly parent: CodingAgentChildSessionParent;
	/** Resolves `workers[].model` ("provider/id" or a bare id); unknown models fall back to the coordinator's. */
	readonly resolveModel?: (key: string) => ReturnType<CodingAgentChildSessionParent["readModel"]> | undefined;
	/** Appends to the coordinator's context and runs a turn when it is idle. */
	readonly deliverToCoordinator: (text: string) => Promise<void>;
	readonly abortCoordinator: () => void;
	readonly publishView: (view: CodingAgentSwarmView | null) => void;
	readonly publishPosts: (posts: readonly Post[]) => void;
	readonly createId: () => string;
	readonly now?: () => number;
	readonly onError?: (error: unknown, operation: string) => void;
	readonly viewDelayMs?: number;
	/** How often the stuck check runs while a swarm runs. */
	readonly superviseEveryMs?: number;
}

interface Crew {
	readonly swarmId: string;
	readonly dispatcher: SubagentDispatcher<WorkerKind>;
}

/**
 * The swarm of one coordinator session. It holds the kernel's state and changes it only through
 * the kernel's rules; every change is persisted as `swarm_*_v1` records before its wakes and
 * interrupts are acted on. Workers are child sessions run by a dispatcher whose turns the kernel
 * starts, so the kernel alone decides who queues and who works.
 */
export class CodingAgentSwarmRuntime implements RuntimeDocumentParticipant {
	private state: SwarmState = EMPTY_SWARM_STATE;
	private readonly log: SwarmRecordLog;
	private readonly publisher: SwarmViewPublisher;
	private readonly tools: readonly RuntimeToolDefinition[];
	private crew: Crew | undefined;
	private readonly pendingTodos = new Map<MemberName, readonly string[]>();
	private readonly halting = new Map<MemberName, Promise<void>>();
	private readonly standbyWaiters = new Map<MemberName, (() => void)[]>();
	private claims = new WriteClaims();
	private readonly usageRefresh = new Set<MemberName>();
	private landingTail: Promise<unknown> = Promise.resolve();
	private coordinatorReply = "";
	private supervisor: ReturnType<typeof setInterval> | undefined;
	private disposed = false;

	constructor(private readonly options: CodingAgentSwarmRuntimeOptions) {
		this.log = new SwarmRecordLog({
			createEntryId: options.createId,
			now: options.now,
			onIssue: (message) => this.report(new Error(message), "read swarm records"),
			onWriteError: (error) => this.report(error, "write swarm records"),
		});
		this.publisher = new SwarmViewPublisher({
			publishView: options.publishView,
			publishPosts: options.publishPosts,
			delayMs: options.viewDelayMs,
		});
		this.tools = createSwarmCoordinatorToolRegistrations({
			spawn: (input, toolCallId) => this.spawn(input, toolCallId),
			land: (worker) => this.landTool(worker),
			remove: (worker, changes) => this.remove(worker, changes),
			end: () => this.endTool(),
			post: (author, input) => this.post(author, input),
			read: (input) => this.read(input),
		}).map(({ tool }) => tool);
	}

	// -------------------------------------------------------------------------
	// Read side

	readTools(): readonly RuntimeToolDefinition[] {
		return this.tools;
	}

	readView(): CodingAgentSwarmView | null {
		return projectSwarmView(this.state);
	}

	readBoard(query: BoardQuery): { readonly posts: readonly Post[]; readonly hasMore: boolean } {
		return queryBoard(this.state, query);
	}

	/** Workers that have not retired make this session a read-only coordinator. */
	isCoordinatorActive(): boolean {
		return isCoordinatorReadOnly(this.state);
	}

	/** `swarm_spawn` is always offered; the other coordinator tools only while a swarm is on. */
	isToolVisible(toolName: string): boolean {
		if (!SWARM_RUNNING_COORDINATOR_TOOL_NAMES.includes(toolName)) return true;
		const phase = this.state.swarm?.phase.kind;
		return phase !== undefined && phase !== "ended";
	}

	// -------------------------------------------------------------------------
	// Document participant: records in, records out, coordinator turns

	async initialize(document: ConversationDocument, context: RuntimeDocumentParticipantContext): Promise<void> {
		this.log.bind(context);
		this.state = foldSwarmEvents(this.log.read(document));
		// Nothing runs after a restart: a live swarm pauses until the user decides.
		this.apply(recoverAfterRestart(this.state, this.ctx()));
		this.publisher.reset(this.state);
		const swarm = this.state.swarm;
		if (swarm && swarm.phase.kind !== "ended") this.restoreCrew(swarm.id);
	}

	onDocumentChanged(): void {
		// The state lives in memory and only grows by appends; the document is never re-read.
	}

	async onSessionEvent(event: StoredSessionEvent): Promise<void> {
		switch (event.type) {
			case "turn.started":
				this.coordinatorTurnStarted();
				return;
			case "message.appended":
				if (event.message.role === "assistant") this.coordinatorReply = assistantText(event.message);
				return;
			case "turn.completed":
			case "turn.cancelled":
			case "turn.failed":
				this.coordinatorTurnEnded();
				await this.log.flush();
				return;
		}
	}

	private coordinatorTurnStarted(): void {
		this.coordinatorReply = "";
		const swarm = this.state.swarm;
		if (!swarm || swarm.phase.kind === "ended") return;
		// The user's next message resumes a paused swarm; notices from before the pause are dropped.
		if (swarm.phase.kind === "paused") this.apply(resumeSwarm(this.state, "redirect", this.ctx()));
		this.startCoordinatorTurn();
	}

	private coordinatorTurnEnded(): void {
		const swarm = this.state.swarm;
		const finalText = this.coordinatorReply;
		this.coordinatorReply = "";
		if (!swarm || swarm.phase.kind === "ended") return;
		this.apply(completeTurn(this.state, { participant: "coordinator", finalText }, this.ctx()));
	}

	// -------------------------------------------------------------------------
	// The one place state changes

	private ctx(): SwarmContext {
		return {
			now: (this.options.now ?? Date.now)(),
			limits: normalizeSwarmLimits({
				maxActiveWorkers: this.options.settings.maxActiveWorkers,
				maxWorkersPerSwarm: this.options.settings.maxWorkersPerSwarm,
				costPauseLimit: this.options.settings.costPauseLimit,
			}),
		};
	}

	/**
	 * Adopts a rule's decision: the state now, the records written in order, and only once they are
	 * written, the interrupts and wakes. Resolves when those have been started.
	 */
	private apply(decision: SwarmDecision): Promise<void> {
		if (this.disposed) return Promise.resolve();
		this.state = decision.state;
		if (decision.events.length === 0 && decision.wake.length === 0 && decision.interrupt.length === 0) {
			return Promise.resolve();
		}
		if (decision.events.length > 0) {
			this.publisher.changed(this.state);
			this.releaseStandbyWaiters();
			this.superviseWhileRunning();
		}
		return this.log.append(decision.events).then(() => {
			if (this.disposed) return;
			for (const participant of decision.interrupt) this.halt(participant);
			for (const participant of decision.wake) this.startTurn(participant);
		});
	}

	private startTurn(participant: Participant): void {
		if (participant === "coordinator") {
			this.startCoordinatorTurn();
			return;
		}
		const decision = beginTurn(this.state, participant, this.ctx());
		const written = this.apply(decision);
		const turn = decision.turn;
		if (turn.kind !== "started") return;
		const delivered = formatWorkerDelivery(turn.posts, turn.directives);
		const text = delivered || (turn.resumesUnfinishedTurn ? RESUME_TEXT : CONTINUE_TEXT);
		void written
			.then(() => this.runWorker(participant, text))
			.catch((error: unknown) => this.workerFailed(participant, error));
	}

	/** Hands the coordinator what was delivered to it, with the roster first. */
	private startCoordinatorTurn(): void {
		const decision = beginTurn(this.state, "coordinator", this.ctx());
		const written = this.apply(decision);
		const turn = decision.turn;
		if (turn.kind !== "started" || (turn.posts.length === 0 && turn.directives.length === 0)) return;
		const text = formatCoordinatorDelivery(this.state, turn.posts, { now: this.ctx().now });
		void written
			.then(() => this.options.deliverToCoordinator(text))
			.catch((error: unknown) => this.report(error, "deliver to the coordinator"));
	}

	/** Stops a participant now. Workers that stay pause on standby; retired ones are let go for good. */
	private halt(participant: Participant): void {
		if (participant === "coordinator") {
			this.options.abortCoordinator();
			return;
		}
		const crew = this.crew;
		const member = this.state.members.get(participant);
		if (!crew || !member || !crew.dispatcher.get(taskNameOf(member))) return;
		const taskName = taskNameOf(member);
		const retiring = member.activity.kind === "retired";
		const previous = this.halting.get(participant) ?? Promise.resolve();
		const operation = previous.then(async () => {
			try {
				await crew.dispatcher.suspend(taskName);
				if (retiring) {
					await crew.dispatcher.releaseIdleHandle(taskName);
					crew.dispatcher.interrupt(taskName);
				}
			} catch (error) {
				this.report(error, `stop swarm worker @${participant}`);
			}
		});
		this.halting.set(participant, operation);
		void operation.finally(() => {
			if (this.halting.get(participant) === operation) this.halting.delete(participant);
		});
	}

	// -------------------------------------------------------------------------
	// Workers

	private ensureCrew(swarmId: string): Crew {
		if (this.crew?.swarmId === swarmId) return this.crew;
		const previous = this.crew;
		if (previous) void previous.dispatcher.dispose().catch((error) => this.report(error, "dispose swarm workers"));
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
				void this.workerTurnEnded(snapshot).catch((error) => this.report(error, "end a worker turn"));
			},
			onBackgroundSettled: (snapshot) => {
				const name = this.memberOfTask(snapshot.taskName);
				if (name) this.apply(finishWaiting(this.state, name, this.ctx()));
			},
			onError: (error, operation) => this.report(error, operation),
		});
		this.crew = { swarmId, dispatcher };
		return this.crew;
	}

	/** After a restart every live worker with a session waits on standby, its session reopened on wake. */
	private restoreCrew(swarmId: string): void {
		const crew = this.ensureCrew(swarmId);
		const parentSessionId = this.options.parent.readParentSessionId();
		const agents: SubagentSnapshot[] = [];
		for (const member of this.state.members.values()) {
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
			this.report(error, "restore swarm workers");
		}
	}

	private async runWorker(name: MemberName, text: string): Promise<void> {
		const member = this.state.members.get(name);
		const swarm = this.state.swarm;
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
		const member = name ? this.state.members.get(name) : undefined;
		if (!name || !member) throw new Error(`No swarm worker runs as ${taskName}`);
		const workspace = workspaceOf(member, this.options.coordinatorCwd);
		const model = member.model ? this.options.resolveModel?.(member.model) : undefined;
		const parent: CodingAgentChildSessionParent = model
			? { ...this.options.parent, readModel: () => model }
			: this.options.parent;
		const todos = this.pendingTodos.get(name);
		this.pendingTodos.delete(name);
		return await openCodingAgentChildSession(parent, {
			operation,
			sessionId: operation === "create" ? this.options.createId() : (snapshot?.id ?? this.options.createId()),
			...(snapshot?.sessionFile ? { sessionFile: snapshot.sessionFile } : {}),
			profile: swarmWorkerProfile({ name, kind: member.kind, workspace }),
			cwd: workspace.cwd,
			todo: {
				...(todos ? { initialItems: todos } : {}),
				onItemsChanged: (items) => this.recordTodos(name, items),
			},
			runtimeTools: createSwarmWorkerToolRegistrations(
				name,
				{
					post: (author, input) => this.post(author, input),
					read: (input) => this.read(input),
					claim: (worker, paths, release) => this.claim(worker, paths, release),
				},
				{ claims: workspace.kind === "claims" },
			),
			backgroundNotifications: "append",
			deniedToolNames: SWARM_WORKER_DENIED_TOOL_NAMES,
			onSessionOpened: (session) => this.watchWorker(name, session),
		});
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
					this.state,
					{ member: name, session: { id: session.sessionId, file: session.sessionPath } },
					this.ctx(),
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
		const current = this.state.members.get(name)?.usage;
		if (!current || sameUsage(current, usage)) return;
		this.apply(recordMemberProgress(this.state, { member: name, usage }, this.ctx()));
	}

	private recordTodos(name: MemberName, items: readonly { readonly status: string }[]): void {
		const todoProgress =
			items.length > 0
				? { done: items.filter(({ status }) => status === "done").length, total: items.length }
				: null;
		const current = this.state.members.get(name)?.todoProgress ?? null;
		if (JSON.stringify(current) === JSON.stringify(todoProgress)) return;
		this.apply(recordMemberProgress(this.state, { member: name, todoProgress }, this.ctx()));
	}

	private async workerTurnEnded(snapshot: SubagentSnapshot): Promise<void> {
		const name = this.memberOfTask(snapshot.taskName);
		if (!name) return;
		this.recordUsage(name, snapshot.usage);
		if (snapshot.errorMessage !== undefined) {
			this.workerFailed(name, snapshot.errorMessage);
			return;
		}
		const member = this.state.members.get(name);
		const copyHash =
			member?.kind === "general" && member.workingCopy.kind === "copy"
				? await this.hashCopy(member.workingCopy.id)
				: undefined;
		const wait = snapshot.standbyReason;
		this.apply(
			completeTurn(
				this.state,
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
					...(copyHash === undefined ? {} : { copyHash }),
				},
				this.ctx(),
			),
		);
	}

	private workerFailed(name: MemberName, error: unknown): void {
		const message = error instanceof Error ? error.message : String(error);
		const decision = failTurn(this.state, { member: name, message }, this.ctx());
		this.apply(decision);
		const delay = decision.retryAfterMs;
		if (delay === null) return;
		setTimeout(() => {
			if (this.disposed || this.state.members.get(name)?.activity.kind !== "working") return;
			this.runWorker(name, RETRY_TEXT).catch((retryError: unknown) => this.workerFailed(name, retryError));
		}, delay).unref?.();
	}

	private async hashCopy(copyId: string): Promise<string | undefined> {
		try {
			return await this.options.host?.workingCopies.contentHash(copyId);
		} catch (error) {
			this.report(error, "hash a working copy");
			return undefined;
		}
	}

	private memberOfTask(taskName: string): MemberName | undefined {
		for (const member of this.state.members.values()) if (taskNameOf(member) === taskName) return member.name;
		return undefined;
	}

	private releaseStandbyWaiters(): void {
		for (const [name, waiters] of this.standbyWaiters) {
			const kind = this.state.members.get(name)?.activity.kind;
			if (kind === "working" || kind === "queued") continue;
			this.standbyWaiters.delete(name);
			for (const resolve of waiters) resolve();
		}
	}

	/** Resolves once the worker is not running a turn, so its copy holds still. */
	private async untilStandby(name: MemberName): Promise<void> {
		const kind = this.state.members.get(name)?.activity.kind;
		if (kind === "working" || kind === "queued") {
			await new Promise<void>((resolve) => {
				const waiters = this.standbyWaiters.get(name) ?? [];
				waiters.push(resolve);
				this.standbyWaiters.set(name, waiters);
			});
		}
		await this.halting.get(name);
	}

	private superviseWhileRunning(): void {
		const running = this.state.swarm?.phase.kind === "running";
		if (running && !this.supervisor) {
			this.supervisor = setInterval(
				() => this.apply(checkStuck(this.state, this.ctx())),
				this.options.superviseEveryMs ?? 60_000,
			);
			this.supervisor.unref?.();
		} else if (!running && this.supervisor) {
			clearInterval(this.supervisor);
			this.supervisor = undefined;
		}
	}

	// -------------------------------------------------------------------------
	// Coordinator tools

	private async spawn(input: SwarmSpawnToolInput, _toolCallId: string): Promise<SwarmToolOutcome> {
		const candidates = input.workers.map(({ name, kind }) => ({ name, kind }));
		const checked = checkSpawn(this.state, "coordinator", candidates, this.ctx());
		if (!checked.ok) throw new Error(describeError(checked.error));
		const current = this.state.swarm;
		const swarmId = current && current.phase.kind !== "ended" ? current.id : toSwarmId(this.options.createId());
		const workers: SpawnWorkerInput[] = [];
		const opened: string[] = [];
		for (const [index, worker] of input.workers.entries()) {
			const fields = {
				name: worker.name,
				brief: worker.brief,
				...(worker.title ? { title: worker.title } : {}),
				...(worker.model ? { model: worker.model } : {}),
				...(worker.agentProfile ? { agentProfile: worker.agentProfile } : {}),
				...(worker.todos?.length ? { todos: worker.todos } : {}),
			};
			if (worker.kind !== "general") {
				workers.push({ ...fields, kind: worker.kind });
				continue;
			}
			const copy = await this.openCopy(swarmId, checked.names[index] as MemberName);
			if (copy.kind === "copy") opened.push(copy.id);
			workers.push({ ...fields, kind: "general", workingCopy: copy });
		}
		const result = spawnWorkers(this.state, { requestedBy: "coordinator", swarmId, workers }, this.ctx());
		if (!result.ok) {
			await Promise.all(opened.map((id) => this.options.host?.workingCopies.forget(id).catch(() => undefined)));
			throw new Error(describeError(result.error));
		}
		for (const worker of input.workers)
			if (worker.todos?.length) this.pendingTodos.set(worker.name as MemberName, worker.todos);
		this.ensureCrew(swarmId);
		await this.apply(result);
		const spawned = result.spawned.map(({ name, briefSeq }): SpawnedWorker => {
			const member = this.state.members.get(name) as Member;
			return {
				name,
				kind: member.kind,
				state: member.activity.kind,
				workingCopy: member.workingCopy?.kind ?? "none",
				briefSeq,
			};
		});
		return { text: spawnedText(spawned), details: { spawned } };
	}

	private async openCopy(swarmId: string, name: MemberName): Promise<OpenedWorkingCopy> {
		const host = this.options.host;
		if (!host) return { kind: "claims", reason: "no-cheap-clone" };
		const id = `${swarmId}-${name}`;
		const workspace = await host.workingCopies.open({ workerId: id, coordinatorCwd: this.options.coordinatorCwd });
		if (workspace.kind === "claims") return { kind: "claims", reason: workspace.reason };
		const hash = await host.workingCopies.contentHash(id);
		return { kind: "copy", id, copyKind: workspace.copyKind, path: workspace.cwd, cwd: workspace.cwd, hash };
	}

	private async landTool(worker: string): Promise<SwarmToolOutcome> {
		const name = requireMemberName(worker);
		await this.untilStandby(name);
		const outcome = await this.land(name);
		const landing =
			outcome.status === "landed" && outcome.landingId ? this.state.landings.get(outcome.landingId) : undefined;
		return { text: landingText(name, outcome, landing?.kind === "landed" && landing.verified), details: outcome };
	}

	/** Lands one worker's copy; landings run one at a time. */
	private land(name: MemberName): Promise<LandingOutcome> {
		const operation = this.landingTail.then(async (): Promise<LandingOutcome> => {
			const prepared = prepareLanding(this.state, { requestedBy: "coordinator", member: name });
			if (!prepared.ok) throw new Error(describeError(prepared.error));
			const copies = this.requireHost().workingCopies;
			const result = await copies.land(prepared.copyId);
			const outcome: LandingOutcome =
				result.status === "landed"
					? {
							status: "landed",
							files: result.files,
							landingId: result.landingId,
							copyHash: await copies.contentHash(prepared.copyId),
						}
					: result.status === "conflicted"
						? { status: "conflicted", files: result.conflicts.map(({ path }) => path) }
						: { status: "retry", files: result.files };
			await this.apply(recordLandingOutcome(this.state, { member: name, outcome }, this.ctx()));
			return outcome;
		});
		this.landingTail = operation.catch(() => undefined);
		return operation;
	}

	private async remove(worker: string, changes: "land" | "discard" | undefined): Promise<SwarmToolOutcome> {
		const name = requireMemberName(worker);
		const plan = prepareRemoval(
			this.state,
			{ requestedBy: "coordinator", member: name, ...(changes ? { changes } : {}) },
			this.ctx(),
		);
		if (!plan.ok) throw new Error(describeError(plan.error));
		await this.apply(plan);
		await this.halting.get(name);
		const settled = await this.settleChanges(name, plan.copyAction);
		if (!settled.ok) return { text: settled.text };
		const retired = await this.retire(name, settled.disposition);
		return {
			text: retired.swarmEnded
				? `@${name} retired. It was the last worker, so the swarm ended and you can write files again.`
				: `@${name} retired.`,
		};
	}

	/** Lands or discards a worker's unlanded changes before it retires. */
	private async settleChanges(
		name: MemberName,
		action: "land" | "discard" | "none",
	): Promise<
		{ readonly ok: true; readonly disposition: RetireDisposition } | { readonly ok: false; readonly text: string }
	> {
		if (action === "none") return { ok: true, disposition: { kind: "clean" } };
		if (action === "land") {
			const outcome = await this.land(name);
			if (outcome.status === "landed") return { ok: true, disposition: { kind: "clean" } };
			return {
				ok: false,
				text:
					outcome.status === "conflicted"
						? `@${name}'s changes conflict with your directory in ${outcome.files.join(", ")}; it stays until they land or you discard them.`
						: `The user changed ${outcome.files.join(", ")} meanwhile; nothing was written and @${name} stays. Try again.`,
			};
		}
		const member = this.state.members.get(name);
		if (member?.workingCopy?.kind !== "copy") return { ok: true, disposition: { kind: "clean" } };
		await this.requireHost().workingCopies.discard(member.workingCopy.id);
		return {
			ok: true,
			disposition: { kind: "discarded", landingId: this.options.createId(), snapshotRef: member.workingCopy.id },
		};
	}

	private async retire(name: MemberName, disposition: RetireDisposition): Promise<{ readonly swarmEnded: boolean }> {
		const retired = retireWorker(this.state, { member: name, disposition }, this.ctx());
		if (!retired.ok) throw new Error(describeError(retired.error));
		this.claims.release(name);
		await this.apply(retired);
		if (retired.swarmEnded) this.swarmEnded();
		return { swarmEnded: retired.swarmEnded };
	}

	private async endTool(): Promise<SwarmToolOutcome> {
		const ended = endSwarm(this.state, this.ctx());
		if (!ended.ok) throw new Error("No swarm is running.");
		await this.apply(ended);
		if (ended.outcome === "ended") {
			this.swarmEnded();
			return { text: "The swarm ended. Every worker retired and you can write files again." };
		}
		return {
			text: `${ended.unlanded.map((name) => `@${name}`).join(", ")} still hold unlanded changes. The user is choosing what happens to them; the swarm ends once they decide.`,
		};
	}

	private swarmEnded(): void {
		const crew = this.crew;
		this.crew = undefined;
		this.claims = new WriteClaims();
		this.superviseWhileRunning();
		if (crew) void crew.dispatcher.dispose().catch((error) => this.report(error, "dispose swarm workers"));
	}

	private post(author: string, input: BoardPostToolInput): SwarmToolOutcome {
		const routed = routePost(
			this.state,
			{ author: author as Participant, to: input.to, intent: input.intent, text: input.text },
			this.ctx(),
		);
		if (!routed.ok) throw new Error(describeError(routed.error));
		this.apply(routed);
		return {
			text: postedText(routed.post.seq, routed.deliveries, input.intent),
			details: { seq: routed.post.seq, deliveries: routed.deliveries },
		};
	}

	private read(input: BoardReadToolInput): SwarmToolOutcome {
		return { text: boardPageText(queryBoard(this.state, input)) };
	}

	private claim(worker: string, paths: readonly string[], release: boolean): SwarmToolOutcome {
		const name = requireMemberName(worker);
		const member = this.state.members.get(name);
		if (member?.kind !== "general" || member.workingCopy.kind !== "claims") {
			throw new Error("You have your own working copy; write claims do not apply to you.");
		}
		if (release) {
			this.claims.release(name, paths);
			return { text: `Released ${paths.join(", ")}.` };
		}
		const result = this.claims.claim(name, paths);
		switch (result.status) {
			case "claimed":
				return { text: `Claimed ${result.paths.join(", ")}. Write only inside your claims.` };
			case "outside":
				throw new Error(`${result.path} is outside the shared directory.`);
			case "taken":
				throw new Error(
					`${result.path} overlaps ${result.heldBy.path}, claimed by @${result.heldBy.owner}. Ask it on the board, or claim something else.`,
				);
		}
	}

	// -------------------------------------------------------------------------
	// User actions (swarm-session-extension-contract.ts)

	/** The stop button: pauses the swarm instead of retiring anyone. Returns how many workers were stopped. */
	pause(): number {
		const decision = pauseSwarm(this.state, "user-stop", this.ctx());
		this.apply(decision);
		return decision.interrupt.filter((participant) => participant !== "coordinator").length;
	}

	async sendDirectMessage(input: {
		readonly worker: string;
		readonly text: string;
	}): Promise<CodingAgentSwarmActionResult> {
		const parsed = parseMemberName(input.worker);
		if (!parsed.ok) return { ok: false, error: `Unknown worker @${input.worker}` };
		const result = directMessage(this.state, { member: parsed.name, text: input.text }, this.ctx());
		if (!result.ok) {
			return {
				ok: false,
				error:
					result.error.kind === "swarm-not-running"
						? "The swarm is paused. Send the coordinator a message to resume it first."
						: describeError(result.error),
			};
		}
		await this.apply(result);
		const member = this.state.members.get(parsed.name);
		if (result.steer !== null && member && this.crew) {
			try {
				await this.crew.dispatcher.steer(taskNameOf(member), result.steer);
			} catch (error) {
				return { ok: false, error: error instanceof Error ? error.message : String(error) };
			}
		}
		return { ok: true };
	}

	async end(
		choice: CodingAgentSwarmEndChoice | undefined,
	): Promise<
		| CodingAgentSwarmActionResult
		| { readonly ok: false; readonly error: "needs-user-choice"; readonly workers: readonly string[] }
	> {
		const ended = endSwarm(this.state, this.ctx());
		if (!ended.ok) return { ok: false, error: "No swarm is running." };
		await this.apply(ended);
		if (ended.outcome === "ended") {
			this.swarmEnded();
			return { ok: true };
		}
		if (!choice) return { ok: false, error: "needs-user-choice", workers: ended.unlanded };
		const failures: string[] = [];
		for (const name of unlandedMembers(this.state)) {
			const decision =
				choice.kind === "land-all" ? "land" : choice.kind === "discard-all" ? "discard" : choice.decisions[name];
			if (!decision) {
				failures.push(`No decision for @${name}`);
				continue;
			}
			await this.halting.get(name);
			const settled = await this.settleChanges(name, decision);
			if (!settled.ok) {
				failures.push(settled.text);
				continue;
			}
			await this.retire(name, settled.disposition);
		}
		return failures.length > 0 ? { ok: false, error: failures.join("\n") } : { ok: true };
	}

	async resumeAfterRestart(decision: "continue" | "end"): Promise<CodingAgentSwarmActionResult> {
		const phase = this.state.swarm?.phase;
		if (phase?.kind !== "paused") return { ok: false, error: "The swarm is not paused." };
		if (decision === "end") {
			const result = await this.end(undefined);
			return result.ok ? result : { ok: false, error: result.error };
		}
		await this.apply(resumeSwarm(this.state, "continue", this.ctx()));
		return { ok: true };
	}

	async undoLanding(landingId: string): Promise<CodingAgentSwarmActionResult> {
		const landing = this.state.landings.get(landingId);
		if (landing?.kind !== "landed" || landing.status !== "applied") {
			return { ok: false, error: "This landing cannot be undone." };
		}
		const copy = this.state.members.get(landing.member)?.workingCopy;
		if (copy?.kind !== "copy") return { ok: false, error: "This landing cannot be undone." };
		const result = await this.requireHost().workingCopies.undo(copy.id, landingId);
		if (result.status === "unavailable") return { ok: false, error: "This landing cannot be undone." };
		if (result.status === "changed") {
			return { ok: false, error: `Changed since the landing: ${result.files.join(", ")}` };
		}
		await this.apply(recordLandingUndone(this.state, landingId, this.ctx()));
		return { ok: true };
	}

	async restoreDiscard(landingId: string): Promise<CodingAgentSwarmActionResult> {
		const landing = this.state.landings.get(landingId);
		if (landing?.kind !== "discarded" || landing.status !== "discarded") {
			return { ok: false, error: "These changes cannot be restored." };
		}
		await this.requireHost().workingCopies.restore(landing.snapshotRef);
		await this.apply(recordDiscardRestored(this.state, landingId, this.ctx()));
		return { ok: true };
	}

	async dispose(): Promise<void> {
		if (this.disposed) return;
		this.publisher.flush();
		this.disposed = true;
		if (this.supervisor) clearInterval(this.supervisor);
		for (const waiters of this.standbyWaiters.values()) for (const resolve of waiters) resolve();
		this.standbyWaiters.clear();
		const crew = this.crew;
		this.crew = undefined;
		await crew?.dispatcher.dispose();
		await this.log.close();
	}

	private requireHost(): CodingAgentSwarmHostPort {
		const host = this.options.host;
		if (!host) throw new Error("This session has no working copies to land from.");
		return host;
	}

	private report(error: unknown, operation: string): void {
		try {
			this.options.onError?.(error, operation);
		} catch {
			// Observers cannot change swarm state.
		}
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

function requireMemberName(raw: string): MemberName {
	const parsed = parseMemberName(raw);
	if (!parsed.ok) throw new Error(`No worker is named ${raw}.`);
	return parsed.name;
}

function assistantText(message: Message): string {
	if (message.role !== "assistant") return "";
	return message.content
		.filter((part) => part.type === "text")
		.map((part) => (part.type === "text" ? part.text : ""))
		.join("");
}

function sameUsage(a: SwarmUsage, b: SwarmUsage): boolean {
	return (["input", "output", "cacheRead", "cacheWrite", "costTotal"] as const).every((key) => a[key] === b[key]);
}
