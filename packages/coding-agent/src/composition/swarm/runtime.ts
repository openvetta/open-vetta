import type { Message } from "@vetta/ai";
import type {
	ConversationDocument,
	RuntimeDocumentParticipant,
	RuntimeDocumentParticipantContext,
	SessionExecutionMode,
} from "@vetta/runtime-core";
import type { RuntimeToolDefinition, StoredSessionEvent } from "@vetta/runtime-core/kernel";
import { WriteClaims } from "@vetta/runtime-node/working-copy";
import {
	type BoardQuery,
	beginTurn,
	checkSpawn,
	checkStuck,
	completeTurn,
	directMessage,
	EMPTY_SWARM_STATE,
	endSwarm,
	foldSwarmEvents,
	formatCoordinatorDelivery,
	formatTasks,
	formatWorkerDelivery,
	hasWorkInProgress,
	isCoordinatorReadOnly,
	type Member,
	type MemberName,
	normalizeSwarmLimits,
	type OpenedWorkingCopy,
	type Participant,
	type Post,
	parseMemberName,
	pauseSwarm,
	prepareRemoval,
	queryBoard,
	type RetireDisposition,
	recordMemberProgress,
	recoverAfterRestart,
	resumeSwarm,
	retireWorker,
	routePost,
	type SpawnWorkerInput,
	type SwarmContext,
	type SwarmDecision,
	type SwarmState,
	settleTasksAtEnd,
	spawnWorkers,
	swarmId as toSwarmId,
	unlandedMembers,
	updateSwarmTasks,
} from "@vetta/runtime-swarm";
import type { CodingAgentToolInterceptor } from "../../interception/tool/contracts.js";
import type { SwarmSessionSettings } from "../../profiles/index.js";
import type { CodingAgentSwarmActivity, CodingAgentSwarmHostPort } from "../contracts/index.js";
import type { CodingAgentChildSessionParent } from "../subagent/child-session.js";
import { createDangerousCommandFlagInterceptor } from "./dangerous-command-flags.js";
import { SwarmBrowserProfiles } from "./swarm-browser-profiles.js";
import { SwarmCrew } from "./swarm-crew.js";
import type { SwarmKernelAccess } from "./swarm-kernel-access.js";
import { SwarmLandings } from "./swarm-landings.js";
import { foldEarlierSwarms, SwarmRecordLog } from "./swarm-records.js";
import type {
	CodingAgentEarlierSwarm,
	CodingAgentEarlierSwarmRecord,
	CodingAgentSwarmActionResult,
	CodingAgentSwarmEndChoice,
	CodingAgentSwarmView,
} from "./swarm-session-extension-contract.js";
import { SWARM_TOOL_PHASES } from "./swarm-tool-phases.js";
import {
	boardPageText,
	CONTINUE_TEXT,
	describeError,
	landingText,
	postedText,
	RESUME_TEXT,
	type SpawnedWorker,
	spawnedText,
} from "./swarm-tool-text.js";
import {
	type BoardPostToolInput,
	type BoardReadToolInput,
	createSwarmCoordinatorToolRegistrations,
	SWARM_RUNNING_COORDINATOR_TOOL_NAMES,
	type SwarmSpawnToolInput,
	type SwarmTasksToolInput,
	type SwarmToolOutcome,
} from "./swarm-tools.js";
import { projectSwarmView, SwarmViewPublisher, summarizeEarlierSwarm } from "./swarm-view.js";
import {
	describeUnknownWorkerModel,
	findSwarmWorkerModel,
	type SwarmWorkerModel,
	swarmModelKey,
} from "./worker-models.js";

export interface CodingAgentSwarmRuntimeOptions {
	readonly coordinatorCwd: string;
	readonly settings: SwarmSessionSettings;
	/** Working copies, usage records and browser profiles; without it general workers use write claims. */
	readonly host?: CodingAgentSwarmHostPort;
	/** What a worker session inherits from the coordinator session. */
	readonly parent: CodingAgentChildSessionParent;
	/** The models this session can use; `workers[].model` must name one of them. */
	readonly readModels: () => readonly SwarmWorkerModel[];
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

/**
 * The swarm of one coordinator session. It holds the kernel's state and changes it only through
 * the kernel's rules; every change is persisted as `swarm_*_v1` records before its wakes and
 * interrupts are acted on. Workers are child sessions run by a dispatcher whose turns the kernel
 * starts, so the kernel alone decides who queues and who works.
 */
export class CodingAgentSwarmRuntime implements RuntimeDocumentParticipant {
	private state: SwarmState = EMPTY_SWARM_STATE;
	/** Swarms this session ran before the current one, oldest first; kept for read-only review. */
	private earlier: SwarmState[] = [];
	private readonly log: SwarmRecordLog;
	private readonly publisher: SwarmViewPublisher;
	private readonly tools: readonly RuntimeToolDefinition[];
	private readonly crew: SwarmCrew;
	private readonly landings: SwarmLandings;
	private readonly browserProfiles: SwarmBrowserProfiles;
	private claims = new WriteClaims();
	private coordinatorReply = "";
	private supervisor: ReturnType<typeof setInterval> | undefined;
	private reportedActivity: CodingAgentSwarmActivity | undefined;
	private disposed = false;

	constructor(private readonly options: CodingAgentSwarmRuntimeOptions) {
		this.log = new SwarmRecordLog({
			createEntryId: options.createId,
			now: options.now,
			onIssue: (message) => this.report(new Error(message), "read swarm records"),
			onWriteError: (error) => this.report(error, "write swarm records"),
		});
		this.browserProfiles = new SwarmBrowserProfiles({
			...(options.host ? { host: options.host } : {}),
			now: () => this.ctx().now,
			changed: () => this.publisher.changed(this.state),
		});
		this.publisher = new SwarmViewPublisher({
			publishView: options.publishView,
			publishPosts: options.publishPosts,
			delayMs: options.viewDelayMs,
			readBrowserWaits: () => this.browserProfiles.waits(),
			readEarlierSwarms: () => this.earlierSummaries(),
		});
		const kernel: SwarmKernelAccess = {
			state: () => this.state,
			ctx: () => this.ctx(),
			apply: (decision) => this.apply(decision),
			report: (error, operation) => this.report(error, operation),
		};
		this.crew = new SwarmCrew({
			kernel,
			coordinatorCwd: options.coordinatorCwd,
			settings: options.settings,
			readClaims: () => this.claims,
			...(options.host ? { host: options.host } : {}),
			parent: options.parent,
			readModels: options.readModels,
			createId: options.createId,
			workerTools: {
				post: (author, input) => this.post(author, input),
				read: (input) => this.read(input),
				claim: (worker, paths, release) => this.claim(worker, paths, release),
			},
			holdBrowserProfile: (worker, profile) => {
				const holder = this.state.members.get(worker)?.session?.id;
				return holder
					? this.holdBrowserProfile({ workerSessionId: holder, ...profile })
					: Promise.resolve({ ok: true });
			},
			isDisposed: () => this.disposed,
		});
		this.landings = new SwarmLandings({
			kernel,
			...(options.host ? { host: options.host } : {}),
			coordinatorCwd: options.coordinatorCwd,
			createId: options.createId,
		});
		this.tools = createSwarmCoordinatorToolRegistrations({
			spawn: (input, toolCallId, reportPhase) => this.spawn(input, toolCallId, reportPhase),
			land: (worker) => this.landTool(worker),
			remove: (worker, changes) => this.remove(worker, changes),
			tasks: (input) => this.updateTasks(input),
			end: (_summary, unfinished) => this.endTool(unfinished),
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
		return projectSwarmView(this.state, this.browserProfiles.waits(), this.earlierSummaries());
	}

	/** An earlier swarm as it ended, with its whole board; null when this session never ran it. */
	readEarlier(swarmId: string): CodingAgentEarlierSwarmRecord | null {
		const state = this.earlier.find((candidate) => candidate.swarm?.id === swarmId);
		const view = state ? projectSwarmView(state) : null;
		return state && view ? { view, posts: state.posts } : null;
	}

	private earlierSummaries(): CodingAgentEarlierSwarm[] {
		return this.earlier.flatMap((state) => summarizeEarlierSwarm(state) ?? []);
	}

	readBoard(query: BoardQuery): { readonly posts: readonly Post[]; readonly hasMore: boolean } {
		return queryBoard(this.state, query);
	}

	/** Workers that have not retired make this session a read-only coordinator. */
	isCoordinatorActive(): boolean {
		return isCoordinatorReadOnly(this.state);
	}

	/**
	 * The coordinator's own check while its swarm runs: in full-access mode no command may pass a
	 * flag from the user's dangerous-flag list, the same rule its workers follow.
	 */
	createCoordinatorCommandGate(readExecutionMode: () => SessionExecutionMode): CodingAgentToolInterceptor {
		return createDangerousCommandFlagInterceptor({
			flags: this.options.settings.dangerousCommandFlags,
			readExecutionMode: () => (this.isCoordinatorActive() ? readExecutionMode() : undefined),
		});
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
		const events = this.log.read(document);
		this.state = foldSwarmEvents(events);
		this.earlier = foldEarlierSwarms(events, this.state.swarm?.id);
		// Nothing runs after a restart: a live swarm pauses until the user decides.
		this.apply(recoverAfterRestart(this.state, this.ctx()));
		this.restoreClaims();
		this.publisher.reset(this.state);
		const swarm = this.state.swarm;
		if (swarm && swarm.phase.kind !== "ended") this.crew.restore(swarm.id);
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
				else if (event.message.role === "user" && event.origin === undefined) this.userSpoke();
				return;
			case "turn.completed":
			case "turn.cancelled":
			case "turn.failed":
				this.coordinatorTurnEnded();
				await this.log.flush();
				return;
		}
	}

	/**
	 * A turn that is not the user's (a notice, a background command finishing) leaves a paused swarm
	 * paused: it takes nothing from the board and wakes no one.
	 */
	private coordinatorTurnStarted(): void {
		this.coordinatorReply = "";
		if (this.state.swarm?.phase.kind !== "running") return;
		this.startCoordinatorTurn();
	}

	/** Only the user's next message resumes a paused swarm; notices from before the pause are dropped. */
	private userSpoke(): void {
		if (this.state.swarm?.phase.kind !== "paused") return;
		this.apply(resumeSwarm(this.state, "redirect", this.ctx()));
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
			}),
		};
	}

	/**
	 * Adopts a rule's decision: the state now, the records written in order, and only once they are
	 * written, the interrupts and wakes. Resolves when those have been started.
	 */
	private apply(decision: SwarmDecision): Promise<void> {
		if (this.disposed) return Promise.resolve();
		// A new swarm replaces the ended one in the kernel's state; the ended one stays here for review.
		if (this.state.swarm && decision.state.swarm && decision.state.swarm.id !== this.state.swarm.id) {
			this.earlier.push(this.state);
		}
		this.state = decision.state;
		if (decision.events.length === 0 && decision.wake.length === 0 && decision.interrupt.length === 0) {
			return Promise.resolve();
		}
		if (decision.events.length > 0) {
			// A turn that ended, paused or retired lets go of its browser profiles.
			this.browserProfiles.releaseUnless((name) => this.state.members.get(name)?.activity.kind === "working");
			this.publisher.changed(this.state);
			this.crew.stateChanged();
			this.superviseWhileRunning();
			this.reportActivity(hasWorkInProgress(this.state));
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
			.then(() => this.crew.run(participant, text))
			.catch((error: unknown) => this.crew.workerFailed(participant, error));
	}

	/** Hands the coordinator what was delivered to it, with the roster first. */
	private startCoordinatorTurn(): void {
		const decision = beginTurn(this.state, "coordinator", this.ctx());
		const written = this.apply(decision);
		const turn = decision.turn;
		if (turn.kind !== "started" || (turn.posts.length === 0 && turn.directives.length === 0)) return;
		const text = formatCoordinatorDelivery(this.state, turn.posts, { now: this.ctx().now });
		void written
			// A pause that landed while the records were written froze this delivery with the rest.
			.then(() => (this.state.swarm?.phase.kind === "running" ? this.options.deliverToCoordinator(text) : undefined))
			.catch((error: unknown) => this.report(error, "deliver to the coordinator"));
	}

	/** Stops a participant now. Workers that stay pause on standby; retired ones are let go for good. */
	private halt(participant: Participant): void {
		if (participant === "coordinator") {
			this.options.abortCoordinator();
			return;
		}
		this.crew.halt(participant);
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

	/**
	 * The model a worker runs on, fixed when it is spawned: the one the coordinator names, else the
	 * user's default worker model, else the coordinator's. A named model must be one this session can
	 * use, otherwise the whole spawn fails; a default that is gone quietly gives way to the coordinator's.
	 */
	private workerModelKey(requested: string | undefined, models: readonly SwarmWorkerModel[]): string {
		if (requested) {
			const model = findSwarmWorkerModel(models, requested);
			if (!model) throw new Error(describeUnknownWorkerModel(requested, models));
			return swarmModelKey(model);
		}
		const preset = this.options.settings.workerDefaultModel;
		const model = preset ? findSwarmWorkerModel(models, preset) : undefined;
		return swarmModelKey(model ?? this.options.parent.readModel());
	}

	private async spawn(
		input: SwarmSpawnToolInput,
		toolCallId: string,
		reportPhase?: (phase: string) => void,
	): Promise<SwarmToolOutcome> {
		const candidates = input.workers.map(({ name, kind, paths }) => ({ name, kind, ...(paths ? { paths } : {}) }));
		const checked = checkSpawn(this.state, "coordinator", candidates, this.ctx(), input.workspace);
		if (!checked.ok) throw new Error(describeError(checked.error));
		const models = this.options.readModels();
		const modelKeys = input.workers.map((worker) => this.workerModelKey(worker.model, models));
		const current = this.state.swarm;
		const swarmId = current && current.phase.kind !== "ended" ? current.id : toSwarmId(this.options.createId());
		const workers: SpawnWorkerInput[] = [];
		const opened: string[] = [];
		const shared = checked.workspace === "shared";
		// Claimed on a copy, so a spawn that fails leaves no claim behind.
		const claims = shared ? new WriteClaims(this.claims.list()) : undefined;
		if (!shared && input.workers.some(({ kind }) => kind === "general"))
			reportPhase?.(SWARM_TOOL_PHASES.preparingCopies);
		for (const [index, worker] of input.workers.entries()) {
			const fields = {
				name: worker.name,
				brief: worker.brief,
				...(worker.title ? { title: worker.title } : {}),
				model: modelKeys[index],
				...(worker.todos?.length ? { todos: worker.todos } : {}),
			};
			if (worker.kind !== "general") {
				workers.push({ ...fields, kind: worker.kind });
				continue;
			}
			const name = checked.names[index] as MemberName;
			if (claims) {
				const paths = claimOrThrow(claims, name, worker.paths ?? []);
				workers.push({
					...fields,
					kind: "general",
					workingCopy: { kind: "claims", reason: "shared-workspace", paths },
				});
				continue;
			}
			const copy = await this.openCopy(swarmId, name);
			if (copy.kind === "copy") opened.push(copy.id);
			workers.push({ ...fields, kind: "general", workingCopy: copy });
		}
		const result = spawnWorkers(
			this.state,
			{
				requestedBy: "coordinator",
				swarmId,
				originToolCallId: toolCallId,
				workspace: checked.workspace,
				goal: input.goal,
				...(input.tasks ? { tasks: input.tasks } : {}),
				workers,
			},
			this.ctx(),
		);
		if (!result.ok) {
			await Promise.all(opened.map((id) => this.options.host?.workingCopies.forget(id).catch(() => undefined)));
			throw new Error(describeError(result.error));
		}
		if (claims) this.claims = claims;
		for (const worker of input.workers)
			if (worker.todos?.length) this.crew.setInitialTodos(worker.name as MemberName, worker.todos);
		this.crew.ensure(swarmId);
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
		const sandboxed = this.options.parent.readParentExecution().mode === "sandbox";
		return { text: spawnedText(spawned, { sandboxed, sharedWorkspace: shared }), details: { spawned } };
	}

	private async openCopy(swarmId: string, name: MemberName): Promise<OpenedWorkingCopy> {
		const host = this.options.host;
		if (!host) return { kind: "claims", reason: "no-cheap-clone", paths: [] };
		const id = `${swarmId}-${name}`;
		const workspace = await host.workingCopies.open({ workerId: id, coordinatorCwd: this.options.coordinatorCwd });
		if (workspace.kind === "claims") return { kind: "claims", reason: workspace.reason, paths: [] };
		const { hash } = await host.workingCopies.measure(id);
		return { kind: "copy", id, copyKind: workspace.copyKind, path: workspace.cwd, cwd: workspace.cwd, hash };
	}

	private async landTool(worker: string): Promise<SwarmToolOutcome> {
		const name = requireMemberName(worker);
		await this.crew.untilStandby(name);
		const outcome = await this.landings.land(name);
		const landing =
			outcome.status === "landed" && outcome.landingId ? this.state.landings.get(outcome.landingId) : undefined;
		return { text: landingText(name, outcome, landing?.kind === "landed" && landing.verified), details: outcome };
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
		await this.crew.halted(name);
		const settled = await this.landings.settle(name, plan.copyAction);
		if (!settled.ok) return { text: settled.text };
		const retired = await this.retire(name, settled.disposition);
		return {
			text: retired.swarmEnded
				? `@${name} retired. It was the last worker, so the swarm ended and you can write files again.`
				: `@${name} retired.`,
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

	private updateTasks(input: SwarmTasksToolInput): SwarmToolOutcome {
		const result = updateSwarmTasks(this.state, input.tasks, this.ctx());
		if (!result.ok) throw new Error(describeError(result.error));
		this.apply(result);
		return { text: formatTasks(result.tasks).join("\n"), details: { tasks: result.tasks } };
	}

	private async endTool(unfinished: readonly number[]): Promise<SwarmToolOutcome> {
		this.apply(settleTasksAtEnd(this.state, unfinished, this.ctx()));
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
		this.claims = new WriteClaims();
		this.superviseWhileRunning();
		this.crew.end();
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
			this.recordClaims(name);
			return { text: `Released ${paths.join(", ")}.` };
		}
		const claimed = claimOrThrow(this.claims, name, paths);
		this.recordClaims(name);
		return { text: `Claimed ${claimed.join(", ")}. Write only inside your claims.` };
	}

	/** Claims are enforced from memory; the member's record keeps them for the panel and for a restart. */
	private recordClaims(name: MemberName): void {
		const claimedPaths = this.claims
			.list()
			.filter((claim) => claim.owner === name)
			.map((claim) => claim.path);
		this.apply(recordMemberProgress(this.state, { member: name, claimedPaths }, this.ctx()));
	}

	private restoreClaims(): void {
		this.claims = new WriteClaims();
		if (this.state.swarm?.phase.kind === "ended") return;
		for (const member of this.state.members.values()) {
			if (member.workingCopy?.kind === "claims") this.claims.claim(member.name, member.workingCopy.paths);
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
		if (result.steer !== null) {
			try {
				await this.crew.steer(parsed.name, result.steer);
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
		// A stopped or restarted turn may have written files it never reported.
		await this.crew.measureCopies();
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
			await this.crew.halted(name);
			const settled = await this.landings.settle(name, decision);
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

	undoLanding(landingId: string): Promise<CodingAgentSwarmActionResult> {
		return this.landings.undo(landingId);
	}

	restoreDiscard(landingId: string): Promise<CodingAgentSwarmActionResult> {
		return this.landings.restoreDiscard(landingId);
	}

	/**
	 * Called before a worker's session first uses a persistent browser profile in a turn: by the host
	 * for its own browser API, and by the worker's tool gate for `agent-browser` shared state. It
	 * resolves once the worker holds the profile until its turn ends; meanwhile the worker shows as
	 * waiting. Sessions that are not this swarm's working workers pass straight through.
	 */
	async holdBrowserProfile(input: {
		readonly workerSessionId: string;
		readonly namespace: string;
		readonly profileId: string;
	}): Promise<CodingAgentSwarmActionResult> {
		const member = [...this.state.members.values()].find(({ session }) => session?.id === input.workerSessionId);
		if (!member || member.activity.kind === "retired") return { ok: true };
		if (member.activity.kind !== "working") {
			return { ok: false, error: `@${member.name} is not running a turn, so it cannot use a browser profile.` };
		}
		try {
			await this.browserProfiles.hold(member.name, input.workerSessionId, input);
			return { ok: true };
		} catch (error) {
			return { ok: false, error: error instanceof Error ? error.message : String(error) };
		}
	}

	async dispose(): Promise<void> {
		if (this.disposed) return;
		this.publisher.flush();
		this.disposed = true;
		this.reportActivity(false);
		if (this.supervisor) clearInterval(this.supervisor);
		this.browserProfiles.releaseAll();
		await this.crew.dispose();
		await this.log.close();
	}

	private reportActivity(working: boolean): void {
		if ((this.reportedActivity?.working ?? false) === working) return;
		// The id reported as working is the one taken back, even if the session's id changed since.
		const coordinatorSessionId = working
			? this.options.parent.readParentSessionId()
			: (this.reportedActivity?.coordinatorSessionId ?? this.options.parent.readParentSessionId());
		this.reportedActivity = { coordinatorSessionId, working };
		try {
			this.options.host?.reportActivity?.(this.reportedActivity);
		} catch (error) {
			this.report(error, "report swarm activity");
		}
	}

	private report(error: unknown, operation: string): void {
		try {
			this.options.onError?.(error, operation);
		} catch {
			// Observers cannot change swarm state.
		}
	}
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

/** Claims every path for `owner` or throws, saying which path and who holds it. */
function claimOrThrow(claims: WriteClaims, owner: MemberName, paths: readonly string[]): readonly string[] {
	const result = claims.claim(owner, paths);
	switch (result.status) {
		case "claimed":
			return result.paths;
		case "outside":
			throw new Error(`${result.path} is outside the shared directory.`);
		case "taken":
			throw new Error(
				`${result.path} overlaps ${result.heldBy.path}, claimed by @${result.heldBy.owner}. Ask it on the board, or claim something else.`,
			);
	}
}
