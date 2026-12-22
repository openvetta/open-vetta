import type {
	SubagentChildFactory,
	SubagentChildHandle,
	SubagentContextRecord,
	SubagentLifecycle,
	SubagentSnapshot,
	SubagentSpawnRequest,
	SubagentTurnEndPolicy,
	SubagentTypeDefinition,
	SubagentWakeInput,
} from "./contracts.js";
import { cloneSnapshot, isActiveStatus, isTerminalStatus, mutableSnapshot } from "./snapshot.js";

const MAX_STOP_CONTINUATIONS = 8;

export interface SubagentRunHooks<TProfile> {
	rekey(run: SubagentRun<TProfile>, previousId: string, nextId: string): void;
	onChanged(): void;
	onTerminal(snapshot: SubagentSnapshot): void;
	onTurnEnded(snapshot: SubagentSnapshot): void;
	onBackgroundSettled(snapshot: SubagentSnapshot): void;
	onSettled(run: SubagentRun<TProfile>): void;
	onError(error: unknown, operation: string): void;
}

export interface SubagentRunOptions<TProfile> {
	readonly factory: SubagentChildFactory<TProfile>;
	readonly lifecycle?: SubagentLifecycle;
	readonly turnEnd: SubagentTurnEndPolicy;
	readonly clock: { now(): number };
	readonly signal: AbortSignal;
	readonly formatInitialMessage: (snapshot: SubagentSnapshot, message: string) => string;
	readonly hooks: SubagentRunHooks<TProfile>;
}

export class SubagentRun<TProfile> {
	private readonly snapshot;
	private handle?: SubagentChildHandle;
	private unsubscribe?: () => void;
	/** The spawn request until its initial prompt is sent; a child suspended before that keeps it. */
	private queuedRequest?: SubagentSpawnRequest;
	private pendingWake?: SubagentWakeInput;
	private startLifecycleCompleted: boolean;
	private stopContinuationCount = 0;
	private executionEpoch: number;
	private endingEpoch: number | undefined;
	private settled = false;
	private settlement: Promise<void>;
	private resolveSettlement: () => void = () => {};
	private disposePromise: Promise<void> | undefined;
	private disposed = false;

	constructor(
		snapshot: SubagentSnapshot,
		queuedRequest: SubagentSpawnRequest | undefined,
		private readonly options: SubagentRunOptions<TProfile>,
	) {
		this.snapshot = mutableSnapshot(snapshot);
		this.queuedRequest = queuedRequest;
		this.startLifecycleCompleted = snapshot.sessionFile !== undefined;
		this.executionEpoch = snapshot.status === "queued" ? 0 : 1;
		this.settlement = this.createSettlement();
		if (isTerminalStatus(snapshot.status) || snapshot.status === "standby") {
			this.settled = true;
			this.resolveSettlement();
		}
	}

	get id(): string {
		return this.snapshot.id;
	}

	get taskName(): string {
		return this.snapshot.taskName;
	}

	get agentType(): string {
		return this.snapshot.agentType;
	}

	get status(): SubagentSnapshot["status"] {
		return this.snapshot.status;
	}

	get hasLiveHandle(): boolean {
		return this.handle !== undefined;
	}

	get hasPendingWake(): boolean {
		return this.pendingWake !== undefined;
	}

	get endedAt(): number | undefined {
		return this.snapshot.endedAt;
	}

	readSnapshot(): SubagentSnapshot {
		return cloneSnapshot(this.snapshot);
	}

	activateQueued(): void {
		if (this.snapshot.status !== "queued") throw new Error(`Subagent "${this.taskName}" is not queued`);
		this.executionEpoch += 1;
		this.snapshot.status = "pending";
		this.options.hooks.onChanged();
	}

	async start(type: SubagentTypeDefinition<TProfile>): Promise<void> {
		const request = this.queuedRequest;
		if (!request) throw new Error(`Subagent "${this.taskName}" has no queued request`);
		const epoch = this.executionEpoch;
		if (!this.handle) {
			const handle = await this.options.factory.create(request, type, this.options.signal);
			if (!this.isCurrent(epoch) || this.disposed) {
				await this.disposeForeignHandle(handle, "dispose stale created child");
				if (this.wasSuspendedBeforeStart()) return;
				throw new Error(
					this.disposed || this.options.signal.aborted
						? "Parent session disposed during subagent spawn"
						: "Subagent changed during spawn",
				);
			}
			try {
				this.attachHandle(handle);
			} catch (error) {
				await this.disposeForeignHandle(handle, "dispose child with conflicting identity");
				throw error;
			}
		}
		const lifecycle = await this.options.lifecycle?.beforeStart?.({
			id: this.snapshot.id,
			agentType: this.snapshot.agentType,
			message: request.message,
		});
		if (!this.isCurrent(epoch)) return;
		if (lifecycle?.blockedReason) throw new SubagentStartBlockedError(lifecycle.blockedReason);
		this.startLifecycleCompleted = true;
		this.queuedRequest = undefined;
		const wake = this.takePendingWake();
		const initial = this.options.formatInitialMessage(this.readSnapshot(), lifecycle?.message ?? request.message);
		void this.runPrompt(epoch, wake ? `${initial}\n\n${wake.text}` : initial, wake?.context);
	}

	/** Records a wake for a standby child that has no slot yet; it starts when the dispatcher grants one. */
	queueWake(input: SubagentWakeInput): void {
		if (this.snapshot.status !== "standby" && !(this.snapshot.status === "queued" && this.pendingWake)) {
			throw new Error(`Subagent "${this.taskName}" is not on standby`);
		}
		this.mergeWake(input);
		if (this.snapshot.status === "standby") {
			this.snapshot.status = "queued";
			this.options.hooks.onChanged();
		}
	}

	/**
	 * Starts the next turn of a standby (or wake-queued) child; the caller already holds its slot.
	 * A child that never sent its initial prompt sends it now, followed by the wake text.
	 */
	async wake(input: SubagentWakeInput | undefined, type: SubagentTypeDefinition<TProfile>): Promise<void> {
		if (this.snapshot.status !== "standby" && this.snapshot.status !== "queued") {
			throw new Error(`Subagent "${this.taskName}" is not on standby`);
		}
		if (input) this.mergeWake(input);
		if (this.queuedRequest) {
			this.executionEpoch += 1;
			this.snapshot.status = "pending";
			this.clearStandbyState();
			this.beginSettlement();
			this.options.hooks.onChanged();
			await this.start(type);
			return;
		}
		const wake = this.takePendingWake();
		if (!wake) throw new Error(`Subagent "${this.taskName}" has nothing to wake for`);
		this.beginExecution(wake.text);
		const epoch = this.executionEpoch;
		try {
			await this.ensureHandle(epoch, type);
		} catch (error) {
			if (this.isCurrent(epoch)) await this.endTurn(error);
			throw error;
		}
		void this.runPrompt(epoch, wake.text, wake.context);
	}

	/**
	 * Stops the current turn and every process the child started, keeping the child and its session.
	 * Unlike interrupt it never retires the child; the returned promise settles once the processes are gone.
	 */
	suspend(): Promise<void> {
		const status = this.snapshot.status;
		if (status === "standby" && this.snapshot.standbyReason) return this.stopStandbyProcesses();
		if (isTerminalStatus(status) || status === "standby") return this.waitForSettled();
		const epoch = this.executionEpoch;
		this.executionEpoch += 1;
		const handle = this.handle;
		this.pendingWake = undefined;
		this.endingEpoch = undefined;
		this.snapshot.status = "standby";
		if (status !== "queued" || this.queuedRequest) this.snapshot.unfinishedTurn = true;
		delete this.snapshot.standbyReason;
		this.snapshot.finalText = handle?.getLastAssistantText() ?? this.snapshot.finalText;
		this.updateUsage();
		this.options.hooks.onChanged();
		if (status === "queued") {
			this.markSettled();
			return this.waitForSettled();
		}
		void this.settleSuspendedExecution(epoch, handle);
		return this.waitForSettled();
	}

	/**
	 * A standby child that still waits on background work: its turn ended, but the processes it
	 * started run on. Suspending ends them, and the work they were doing counts as unfinished.
	 */
	private async stopStandbyProcesses(): Promise<void> {
		delete this.snapshot.standbyReason;
		this.snapshot.unfinishedTurn = true;
		this.options.hooks.onChanged();
		try {
			await this.handle?.stopProcesses?.();
		} catch (error) {
			this.options.hooks.onError(error, "stop standby subagent processes");
		}
		return this.waitForSettled();
	}

	/** Disposes the session of an idle standby child; the next wake reopens it. */
	async releaseIdleHandle(): Promise<boolean> {
		if (this.snapshot.status !== "standby" || !this.settled || !this.handle) return false;
		await this.releaseHandle();
		return true;
	}

	async steer(text: string): Promise<void> {
		if (!isActiveStatus(this.snapshot.status) || !this.handle) {
			throw new Error(`Subagent "${this.taskName}" has no running turn to steer`);
		}
		if (!this.handle.steer) throw new Error(`Subagent "${this.taskName}" does not support steering`);
		await this.handle.steer(text);
	}

	async sendMessage(message: string): Promise<void> {
		if (!this.handle) throw new Error(`Subagent "${this.taskName}" has no live session`);
		await this.handle.sendMessage(message);
	}

	async followUpActive(message: string): Promise<void> {
		if (!this.handle) throw new Error(`Subagent "${this.taskName}" has no live session`);
		await this.handle.followUp(message);
		if (isActiveStatus(this.snapshot.status)) {
			this.snapshot.task = message;
			this.options.hooks.onChanged();
		}
	}

	async resume(message: string, type: SubagentTypeDefinition<TProfile>): Promise<void> {
		if (!isTerminalStatus(this.snapshot.status)) throw new Error(`Subagent "${this.taskName}" is still active`);
		await this.waitForSettled();
		this.beginExecution(message);
		const epoch = this.executionEpoch;
		await this.ensureHandle(epoch, type);
		void this.runPrompt(epoch, message);
	}

	interrupt(): SubagentSnapshot {
		if (isTerminalStatus(this.snapshot.status)) return this.readSnapshot();
		const holdsExecution = !this.settled;
		const epoch = this.executionEpoch;
		this.executionEpoch += 1;
		const handle = this.handle;
		this.queuedRequest = undefined;
		this.pendingWake = undefined;
		delete this.snapshot.standbyReason;
		this.snapshot.finalText = handle?.getLastAssistantText() ?? this.snapshot.finalText;
		this.updateUsage();
		this.commitTerminal("interrupted");
		this.options.hooks.onTerminal(this.readSnapshot());
		if (holdsExecution) void this.settleInterruptedExecution(epoch, handle);
		return this.readSnapshot();
	}

	async fail(error: unknown, prefix?: string): Promise<void> {
		if (isTerminalStatus(this.snapshot.status)) return;
		this.executionEpoch += 1;
		this.queuedRequest = undefined;
		this.pendingWake = undefined;
		delete this.snapshot.standbyReason;
		this.snapshot.finalText = this.handle?.getLastAssistantText() ?? this.snapshot.finalText;
		this.updateUsage();
		this.commitTerminal("failed", prefix ? `${prefix}: ${errorMessage(error)}` : errorMessage(error));
		this.options.hooks.onTerminal(this.readSnapshot());
		await this.releaseHandle();
		this.markSettled();
	}

	waitForSettled(): Promise<void> {
		return this.settlement;
	}

	releaseHandle(): Promise<void> {
		this.detachSubscriptions();
		const handle = this.handle;
		this.handle = undefined;
		if (!handle) return Promise.resolve();
		return this.disposeForeignHandle(handle, `dispose child "${this.taskName}"`);
	}

	dispose(): Promise<void> {
		if (this.disposePromise) return this.disposePromise;
		this.disposePromise = this.performDispose();
		return this.disposePromise;
	}

	private async performDispose(): Promise<void> {
		this.disposed = true;
		if (!isTerminalStatus(this.snapshot.status)) this.interrupt();
		await this.waitForSettled();
		await this.releaseHandle();
	}

	private beginExecution(message: string): void {
		this.executionEpoch += 1;
		this.stopContinuationCount = 0;
		this.endingEpoch = undefined;
		this.snapshot.status = "running";
		this.snapshot.task = message;
		this.snapshot.endedAt = undefined;
		this.snapshot.errorMessage = undefined;
		this.clearStandbyState();
		this.beginSettlement();
		this.options.hooks.onChanged();
	}

	private clearStandbyState(): void {
		delete this.snapshot.standbyReason;
		delete this.snapshot.unfinishedTurn;
	}

	/** Standby fields stay absent rather than undefined: ordinary subagent snapshots never carry them. */
	private setStandbyReason(handle: SubagentChildHandle | undefined): void {
		const reason = handle?.readWait?.();
		if (reason) this.snapshot.standbyReason = { ...reason };
		else delete this.snapshot.standbyReason;
	}

	private mergeWake(input: SubagentWakeInput): void {
		const previous = this.pendingWake;
		this.pendingWake = previous
			? {
					text: `${previous.text}\n\n${input.text}`,
					context: [...(previous.context ?? []), ...(input.context ?? [])],
				}
			: input;
	}

	private takePendingWake(): SubagentWakeInput | undefined {
		const wake = this.pendingWake;
		this.pendingWake = undefined;
		return wake;
	}

	private wasSuspendedBeforeStart(): boolean {
		return !this.disposed && !this.options.signal.aborted && this.snapshot.status === "standby";
	}

	private async ensureHandle(epoch: number, type: SubagentTypeDefinition<TProfile>): Promise<void> {
		if (this.handle) return;
		const reopen = this.options.factory.reopen;
		if (!reopen) throw new Error(`Subagent "${this.id}" is not live and reopen is not supported`);
		const handle = await reopen(this.readSnapshot(), type, this.options.signal);
		if (!this.isCurrent(epoch) || this.disposed) {
			await this.disposeForeignHandle(handle, "dispose stale reopened child");
			throw new Error(
				this.disposed || this.options.signal.aborted
					? "Parent session disposed during subagent reopen"
					: "Subagent changed during reopen",
			);
		}
		try {
			this.attachHandle(handle);
		} catch (error) {
			await this.disposeForeignHandle(handle, "dispose reopened child with conflicting identity");
			throw error;
		}
	}

	private attachHandle(handle: SubagentChildHandle): void {
		const previousId = this.snapshot.id;
		this.options.hooks.rekey(this, previousId, handle.sessionId);
		this.snapshot.id = handle.sessionId;
		this.snapshot.sessionFile = handle.sessionFile;
		this.handle = handle;
		this.unsubscribe = handle.subscribe((event) => {
			if (event.type === "agent_start" && this.snapshot.status === "pending") {
				this.snapshot.status = "running";
				this.options.hooks.onChanged();
			}
			if (event.type === "agent_end") void this.onChildAgentEnd(this.executionEpoch);
			if (event.type === "background_settled") this.onBackgroundSettled();
		});
	}

	private onBackgroundSettled(): void {
		if (this.snapshot.status === "standby" && this.settled) {
			this.setStandbyReason(this.handle);
			this.options.hooks.onChanged();
		}
		this.options.hooks.onBackgroundSettled(this.readSnapshot());
	}

	private async runPrompt(epoch: number, message: string, context?: readonly SubagentContextRecord[]): Promise<void> {
		const handle = this.handle;
		if (!handle || !this.isCurrent(epoch)) return;
		try {
			this.snapshot.status = "running";
			this.options.hooks.onChanged();
			await (context && context.length > 0 ? handle.prompt(message, context) : handle.prompt(message));
			if (this.isCurrent(epoch) && !handle.isStreaming() && this.snapshot.status === "running") {
				await this.onChildAgentEnd(epoch);
			}
		} catch (error) {
			if (!this.isCurrent(epoch) || !isActiveStatus(this.snapshot.status)) return;
			if (this.options.turnEnd === "standby") await this.endTurn(error);
			else await this.fail(error);
		}
	}

	private async onChildAgentEnd(epoch: number): Promise<void> {
		if (!this.isCurrent(epoch) || !isActiveStatus(this.snapshot.status) || this.endingEpoch === epoch) return;
		this.endingEpoch = epoch;
		try {
			this.snapshot.finalText = this.handle?.getLastAssistantText();
			this.updateUsage();
			let continuation: string | undefined;
			if (this.startLifecycleCompleted) {
				try {
					continuation = (
						await this.options.lifecycle?.beforeStop?.({
							id: this.snapshot.id,
							agentType: this.snapshot.agentType,
							generation: this.snapshot.generation,
							stopHookActive: this.stopContinuationCount > 0,
							lastAssistantText: this.snapshot.finalText,
							sessionFile: this.snapshot.sessionFile,
							interrupted: false,
						})
					)?.continuation;
				} catch (error) {
					this.options.hooks.onError(error, "subagent beforeStop lifecycle");
				}
			}
			if (!this.isCurrent(epoch) || !isActiveStatus(this.snapshot.status)) return;
			if (continuation && this.handle && this.stopContinuationCount < MAX_STOP_CONTINUATIONS) {
				this.stopContinuationCount += 1;
				this.endingEpoch = undefined;
				void this.runPrompt(epoch, continuation);
				return;
			}
			if (this.options.turnEnd === "standby") {
				await this.endTurn();
				return;
			}
			this.commitTerminal("completed");
			this.options.hooks.onTerminal(this.readSnapshot());
			this.markSettled();
		} finally {
			if (this.endingEpoch === epoch) this.endingEpoch = undefined;
		}
	}

	/** Standby turn end: the child keeps its session and gives its slot back; a failed turn records the error. */
	private async endTurn(error?: unknown): Promise<void> {
		this.executionEpoch += 1;
		this.snapshot.status = "standby";
		this.snapshot.errorMessage = error === undefined ? undefined : errorMessage(error);
		this.snapshot.finalText = this.handle?.getLastAssistantText() ?? this.snapshot.finalText;
		this.setStandbyReason(this.handle);
		this.updateUsage();
		this.options.hooks.onChanged();
		this.markSettled();
		this.options.hooks.onTurnEnded(this.readSnapshot());
	}

	private async settleSuspendedExecution(epoch: number, handle: SubagentChildHandle | undefined): Promise<void> {
		if (handle) {
			try {
				await handle.abort();
				await handle.waitForIdle();
			} catch (error) {
				this.options.hooks.onError(error, "abort suspended subagent child");
			}
			try {
				await handle.stopProcesses?.();
			} catch (error) {
				this.options.hooks.onError(error, "stop suspended subagent processes");
			}
		}
		if (this.executionEpoch !== epoch + 1) return;
		this.snapshot.finalText = handle?.getLastAssistantText() ?? this.snapshot.finalText;
		this.setStandbyReason(handle);
		this.updateUsage();
		this.options.hooks.onChanged();
		this.markSettled();
	}

	private async settleInterruptedExecution(epoch: number, handle: SubagentChildHandle | undefined): Promise<void> {
		if (handle) {
			try {
				await handle.abort();
				await handle.waitForIdle();
			} catch (error) {
				this.options.hooks.onError(error, "abort subagent child");
			}
		}
		if (this.startLifecycleCompleted) {
			try {
				await this.options.lifecycle?.beforeStop?.({
					id: this.snapshot.id,
					agentType: this.snapshot.agentType,
					generation: this.snapshot.generation,
					stopHookActive: this.stopContinuationCount > 0,
					lastAssistantText: this.snapshot.finalText,
					sessionFile: this.snapshot.sessionFile,
					interrupted: true,
				});
			} catch (error) {
				this.options.hooks.onError(error, "interrupted subagent beforeStop lifecycle");
			}
		}
		if (this.executionEpoch === epoch + 1) this.markSettled();
	}

	private commitTerminal(status: "completed" | "failed" | "interrupted", error?: string): void {
		this.snapshot.status = status;
		this.snapshot.endedAt = this.options.clock.now();
		this.snapshot.errorMessage = error;
		this.snapshot.generation += 1;
		this.options.hooks.onChanged();
	}

	private updateUsage(): void {
		const usage = this.handle?.readUsage?.();
		if (usage) this.snapshot.usage = { ...usage };
	}

	private detachSubscriptions(): void {
		this.unsubscribe?.();
		this.unsubscribe = undefined;
	}

	private async disposeForeignHandle(handle: SubagentChildHandle, operation: string): Promise<void> {
		try {
			await handle.dispose();
		} catch (error) {
			this.options.hooks.onError(error, operation);
		}
	}

	private isCurrent(epoch: number): boolean {
		return this.executionEpoch === epoch && !this.disposed;
	}

	private beginSettlement(): void {
		this.settled = false;
		this.settlement = this.createSettlement();
	}

	private createSettlement(): Promise<void> {
		return new Promise((resolve) => {
			this.resolveSettlement = resolve;
		});
	}

	private markSettled(): void {
		if (this.settled) return;
		this.settled = true;
		this.resolveSettlement();
		this.options.hooks.onSettled(this);
	}
}

function errorMessage(error: unknown): string {
	return error instanceof Error ? error.message : String(error);
}

export class SubagentStartBlockedError extends Error {
	constructor(message: string) {
		super(message);
		this.name = "SubagentStartBlockedError";
	}
}
