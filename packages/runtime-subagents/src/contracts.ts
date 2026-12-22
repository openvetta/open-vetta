export type SubagentTypeId = string;

/**
 * `standby`: between turns, holding no concurrency slot and running no model, until woken.
 * Terminal states mean the child is retired.
 */
export type SubagentStatus = "queued" | "pending" | "running" | "standby" | "completed" | "failed" | "interrupted";

/** Why a standby child is waiting for something it started. Absent on a standby child means it is idle. */
export interface SubagentStandbyReason {
	readonly kind: string;
	readonly label: string;
	readonly since: number;
}

/** Model-visible context committed in the same turn as the prompt that carries it. */
export interface SubagentContextRecord {
	readonly type: string;
	readonly text: string;
}

export interface SubagentWakeInput {
	readonly text: string;
	readonly context?: readonly SubagentContextRecord[];
}

export interface SubagentUsageSnapshot {
	readonly input: number;
	readonly output: number;
	readonly cacheRead: number;
	readonly cacheWrite: number;
	readonly costTotal: number;
}

export interface SubagentSnapshot {
	readonly id: string;
	readonly taskName: string;
	readonly path: string;
	readonly agentType: SubagentTypeId;
	readonly status: SubagentStatus;
	readonly task: string;
	readonly parentSessionId: string;
	/** Tool call in the parent conversation that created this child. */
	readonly originToolCallId?: string;
	readonly sessionFile?: string;
	readonly startedAt: number;
	readonly endedAt?: number;
	readonly finalText?: string;
	readonly errorMessage?: string;
	readonly usage: SubagentUsageSnapshot;
	readonly generation: number;
	readonly title?: string;
	/** Automatic parent notification policy for this generation. */
	readonly deliveryMode?: "terminal" | "batch";
	/** Stable batch barrier identity when deliveryMode is batch. */
	readonly batchId?: string;
	/** Set only while standby: what the child still waits for. */
	readonly standbyReason?: SubagentStandbyReason;
	/** The child was stopped mid-turn (suspend or parent restart); cleared by the next wake. */
	readonly unfinishedTurn?: boolean;
}

export interface SubagentSpawnRequest {
	readonly taskName: string;
	readonly originToolCallId?: string;
	readonly message: string;
	readonly agentType: SubagentTypeId;
	readonly title?: string;
	readonly deliveryMode?: "terminal" | "batch";
	readonly batchId?: string;
}

export interface SubagentTypeDefinition<TProfile = unknown> {
	readonly id: SubagentTypeId;
	readonly label: string;
	readonly description: string;
	readonly profile: TProfile;
}

export interface SubagentTypeRegistryLike<TProfile = unknown> {
	get(id: SubagentTypeId): SubagentTypeDefinition<TProfile> | undefined;
	list(): readonly SubagentTypeDefinition<TProfile>[];
	ids(): readonly SubagentTypeId[];
}

export interface SubagentChildEvent {
	/** `background_settled`: background work the child started ended and its notice is already in the child's context. */
	readonly type: "agent_start" | "agent_end" | "background_settled";
}

export interface SubagentChildHandle {
	readonly sessionId: string;
	readonly sessionFile?: string;
	prompt(text: string, context?: readonly SubagentContextRecord[]): Promise<void>;
	/** Injects text into the running turn without starting a new one. */
	steer?(text: string): Promise<void>;
	/** Ends every process tree the child started and resolves once they have exited. */
	stopProcesses?(): Promise<void>;
	readWait?(): SubagentStandbyReason | undefined;
	sendMessage(text: string): Promise<void>;
	followUp(text: string): Promise<void>;
	abort(): void | Promise<void>;
	waitForIdle(): Promise<void>;
	isStreaming(): boolean;
	getLastAssistantText(): string | undefined;
	readUsage?(): SubagentUsageSnapshot;
	dispose(): void | Promise<void>;
	subscribe(listener: (event: SubagentChildEvent) => void): () => void;
}

export interface SubagentChildFactory<TProfile = unknown> {
	create(
		request: SubagentSpawnRequest,
		type: SubagentTypeDefinition<TProfile>,
		signal?: AbortSignal,
	): Promise<SubagentChildHandle>;
	reopen?(
		snapshot: SubagentSnapshot,
		type: SubagentTypeDefinition<TProfile>,
		signal?: AbortSignal,
	): Promise<SubagentChildHandle>;
}

export interface SubagentStartLifecycleInput {
	readonly id: string;
	readonly agentType: string;
	readonly message: string;
}

export interface SubagentStartLifecycleResult {
	readonly message?: string;
	readonly blockedReason?: string;
}

export interface SubagentStopLifecycleInput {
	readonly id: string;
	readonly agentType: string;
	readonly generation: number;
	readonly stopHookActive: boolean;
	readonly lastAssistantText?: string;
	readonly sessionFile?: string;
	readonly interrupted: boolean;
}

export interface SubagentStopLifecycleResult {
	readonly continuation?: string;
}

export interface SubagentLifecycle {
	beforeStart?(input: SubagentStartLifecycleInput): Promise<SubagentStartLifecycleResult | undefined>;
	beforeStop?(input: SubagentStopLifecycleInput): Promise<SubagentStopLifecycleResult | undefined>;
}

export interface SubagentDeliveryMarker {
	readonly id: string;
	readonly generation: number;
}

export interface SubagentRecoveryState {
	readonly agents: readonly SubagentSnapshot[];
	readonly delivered: readonly SubagentDeliveryMarker[];
}

export type SubagentTurnEndPolicy = "retire" | "standby";
export type SubagentRecoveryPolicy = "terminal" | "standby";

export interface SubagentCoordinatorOptions<TProfile = unknown> {
	readonly factory: SubagentChildFactory<TProfile>;
	readonly typeRegistry: SubagentTypeRegistryLike<TProfile>;
	readonly parentSessionId: string;
	readonly maxConcurrent?: number;
	readonly lifecycle?: SubagentLifecycle;
	readonly onNotify?: (agents: readonly SubagentSnapshot[]) => void;
	readonly onUpdate?: (agents: readonly SubagentSnapshot[]) => void;
	readonly onDeliveryClaimed?: (marker: SubagentDeliveryMarker) => void;
	readonly onError?: (error: unknown, operation: string) => void;
	readonly formatInitialMessage?: (snapshot: SubagentSnapshot, message: string) => string;
	readonly clock?: { now(): number };
	readonly idGenerator?: { next(): string };
	readonly notificationDelayMs?: number;
}

export interface SubagentWaitOptions {
	readonly targets?: readonly string[];
	readonly timeoutMs?: number;
}

export interface SubagentWaitResult {
	readonly timedOut: boolean;
	readonly agents: readonly SubagentSnapshot[];
}

/** Product tools depend on this control contract, never on a concrete coordinator. */
export interface SubagentCoordinatorPort {
	list(): readonly SubagentSnapshot[];
	get(target: string): SubagentSnapshot | undefined;
	clearFinished(): number;
	registeredTypeIds(): readonly SubagentTypeId[];
	spawn(request: SubagentSpawnRequest): Promise<SubagentSnapshot>;
	spawnMany(requests: readonly SubagentSpawnRequest[]): readonly SubagentSnapshot[];
	sendMessage(target: string, message: string): Promise<SubagentSnapshot>;
	followUp(target: string, message: string): Promise<SubagentSnapshot>;
	interrupt(target: string): SubagentSnapshot;
	interruptAll(): readonly SubagentSnapshot[];
	wait(options?: SubagentWaitOptions): Promise<SubagentWaitResult>;
	dispose(): Promise<void>;
}

export const TASK_NAME_PATTERN = /^[a-z][a-z0-9_]*$/;
export const SUBAGENT_FINAL_TEXT_LIMIT = 16 * 1024;

export function isValidTaskName(name: string): boolean {
	return name.length > 0 && name !== "root" && TASK_NAME_PATTERN.test(name);
}

export function taskPath(taskName: string): string {
	return `/root/${taskName}`;
}

export function emptyUsage(): SubagentUsageSnapshot {
	return { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, costTotal: 0 };
}

export function clipFinalText(text: string | undefined, limit = SUBAGENT_FINAL_TEXT_LIMIT): string | undefined {
	if (text === undefined || text.length <= limit) return text;
	return `${text.slice(0, limit)}\n…[truncated ${text.length - limit} chars; see child transcript]`;
}
