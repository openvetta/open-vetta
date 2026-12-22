import type { DeliveryIntent } from "../delivery-intent.js";
import type { RetryBudget } from "../retry-budget.js";
import type { Asker, MemberName, Participant, Recipient } from "./names.js";

declare const swarmIdBrand: unique symbol;
declare const postSeqBrand: unique symbol;
declare const workIdBrand: unique symbol;

export type SwarmId = string & { readonly [swarmIdBrand]: true };
/** A post's number on the board: 1, 2, 3… within one swarm. */
export type PostSeq = number & { readonly [postSeqBrand]: true };
/** A piece of work's number: 1, 2, 3… within one swarm. */
export type WorkId = number & { readonly [workIdBrand]: true };

export const swarmId = (value: string) => value as SwarmId;
export const postSeq = (value: number) => value as PostSeq;
export const workId = (value: number) => value as WorkId;

// ---------------------------------------------------------------------------
// Limits and constants (contracts.md「设置项」)

export interface SwarmLimits {
	/** Workers running a model at once; more wait in the queue. */
	readonly maxActiveWorkers: number;
	/** Workers one swarm may ever spawn, retired ones included; more are refused. */
	readonly maxWorkersPerSwarm: number;
}

export const DEFAULT_SWARM_LIMITS: SwarmLimits = { maxActiveWorkers: 5, maxWorkersPerSwarm: 16 };
export const MAX_ACTIVE_WORKERS_RANGE = { min: 1, max: 8 } as const;
export const MAX_WORKERS_PER_SWARM_RANGE = { min: 1, max: 64 } as const;
/** `swarm_spawn` takes 1 to 8 workers per call. */
export const MAX_SPAWN_BATCH = 8;
/** Replies delivered into the coordinator's context are cut here; the board keeps the whole text. */
export const COORDINATOR_CLIP_CHARS = 4096;
/** A background command running this long earns one reminder to the coordinator. */
export const LONG_COMMAND_REMINDER_MS = 30 * 60 * 1000;
/** How much of a user's direct message the coordinator's notice quotes. */
export const DIRECTIVE_EXCERPT_CHARS = 80;
/** Questions a worker may ask one member for the same piece of work before more go out as inform. */
export const MAX_QUESTIONS_PER_WORK = 3;
export const BOARD_READ_DEFAULT_LIMIT = 20;
export const BOARD_READ_MAX_LIMIT = 100;

/** Settings are user input: clamp them into the documented ranges. */
export function normalizeSwarmLimits(raw: Partial<SwarmLimits> | undefined): SwarmLimits {
	const clamp = (value: number | undefined, range: { min: number; max: number }, fallback: number) =>
		value === undefined || !Number.isFinite(value)
			? fallback
			: Math.min(range.max, Math.max(range.min, Math.trunc(value)));
	return {
		maxActiveWorkers: clamp(raw?.maxActiveWorkers, MAX_ACTIVE_WORKERS_RANGE, DEFAULT_SWARM_LIMITS.maxActiveWorkers),
		maxWorkersPerSwarm: clamp(
			raw?.maxWorkersPerSwarm,
			MAX_WORKERS_PER_SWARM_RANGE,
			DEFAULT_SWARM_LIMITS.maxWorkersPerSwarm,
		),
	};
}

/** What every rule needs from outside: the clock and the user's limits. */
export interface SwarmContext {
	readonly now: number;
	readonly limits: SwarmLimits;
}

// ---------------------------------------------------------------------------
// Swarm

export type PauseReason = "user-stop" | "app-restart";

export type SwarmPhase =
	| { readonly kind: "running" }
	| { readonly kind: "paused"; readonly reason: PauseReason; readonly at: number }
	/** The user must decide what happens to unlanded changes before every worker retires. */
	| { readonly kind: "ending"; readonly at: number }
	| { readonly kind: "ended"; readonly at: number };

/**
 * Where general workers write, fixed by the spawn that opens the swarm. `copy`: each in its own working
 * copy, landed by the coordinator. `shared`: all in the coordinator's directory, each inside the paths it
 * was given, with every edit in place at once. One swarm never mixes them: landing a copy could overwrite
 * a file another worker is in the middle of.
 */
export type SwarmWorkspace = "copy" | "shared";

export type CoordinatorActivity =
	| { readonly kind: "idle" }
	/** `integrating`: authors of the replies delivered at the start of this turn. */
	| { readonly kind: "working"; readonly integrating: readonly Participant[] };

export type SwarmTaskStatus = "pending" | "in_progress" | "done" | "cancelled";

/** A piece of the goal, planned by the coordinator, which also decides when it is done. */
export interface SwarmTask {
	/** 1, 2, 3… within one swarm. */
	readonly id: number;
	readonly title: string;
	readonly worker: MemberName | null;
	readonly status: SwarmTaskStatus;
}

/** Persisted as `swarm_state_v1`. */
export interface SwarmRecord {
	readonly id: SwarmId;
	readonly rev: number;
	readonly startedAt: number;
	readonly phase: SwarmPhase;
	readonly coordinator: CoordinatorActivity;
	/** The coordinator's tool call that spawned the first worker; the timeline hangs the swarm's card on it. */
	readonly originToolCallId: string | null;
	readonly workspace: SwarmWorkspace;
	/** What the swarm is for, one line in the user's language; null when the coordinator gave none. */
	readonly goal: string | null;
	/** The plan, in the order the coordinator wrote it. */
	readonly tasks: readonly SwarmTask[];
}

// ---------------------------------------------------------------------------
// Members

export type WorkerKind = "general" | "readonly" | "verifier";

export type WaitReason =
	| {
			readonly kind: "background-command";
			readonly label: string;
			readonly since: number;
			/** The coordinator was told once that this command runs long. */
			readonly reminded: boolean;
	  }
	| { readonly kind: "browser-profile"; readonly profileId: string; readonly since: number };

export type BlockReason =
	| { readonly kind: "sync-conflict"; readonly files: readonly string[] }
	| { readonly kind: "retry-exhausted"; readonly message: string };

export type MemberActivity =
	/** Has work but no free slot. */
	| { readonly kind: "queued" }
	| {
			readonly kind: "working";
			/** Authors of the replies delivered at the start of this turn. */
			readonly integrating: readonly Participant[];
			/** Set while a failed model request is being retried. */
			readonly retry: { readonly used: number; readonly max: number } | null;
	  }
	/** Standby with nothing running. */
	| { readonly kind: "idle" }
	/** Standby while its background command runs or it waits for a browser profile. */
	| { readonly kind: "waiting"; readonly wait: WaitReason }
	/** Standby until someone resolves the reason; cleared when it picks up its next work. */
	| { readonly kind: "blocked"; readonly reason: BlockReason }
	| { readonly kind: "retired"; readonly at: number };

/** The same shape as the working copy service's reasons (ADR-0181). */
export type UseClaimsReason = "no-cheap-clone" | "git-unavailable" | "unborn-repository" | "copies-inside-directory";

/** Why a general worker has no copy: none could be made, or the swarm was opened on the shared directory. */
export type ClaimsReason = UseClaimsReason | "shared-workspace";

/** A copy's content as the host measured it: its hash and how many files it would land. */
export interface CopyContent {
	readonly hash: string;
	readonly files: number;
}

/** A copy's content and the last board post that existed when it was first seen. */
export interface CopyVersion extends CopyContent {
	readonly sinceSeq: PostSeq | 0;
}

export type WorkingCopyState =
	| {
			readonly kind: "copy";
			/** The working copy service's id. */
			readonly id: string;
			readonly copyKind: "git-worktree" | "clone";
			readonly path: string;
			readonly cwd: string;
			readonly version: CopyVersion;
			/** Hash of the copy when nothing in it was waiting to land; null after an undo. */
			readonly cleanHash: string | null;
	  }
	/** The worker writes the coordinator's directory, only inside the paths it claimed. */
	| { readonly kind: "claims"; readonly reason: ClaimsReason; readonly paths: readonly string[] };

export interface SwarmUsage {
	readonly input: number;
	readonly output: number;
	readonly cacheRead: number;
	readonly cacheWrite: number;
	readonly costTotal: number;
}

export const ZERO_USAGE: SwarmUsage = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, costTotal: 0 };

/** One item of a worker's own todo list, as the user reads it. */
export interface MemberTodo {
	readonly content: string;
	readonly status: "pending" | "in_progress" | "done";
}

interface MemberBase {
	readonly name: MemberName;
	readonly rev: number;
	/** Fixed palette index, assigned in spawn order and never reused. */
	readonly colorIndex: number;
	/** Fixed hive cell, assigned in spawn order; a retired worker's cell stays empty. */
	readonly hiveSlot: number;
	readonly spawnedAt: number;
	readonly title: string | null;
	readonly model: string | null;
	readonly session: { readonly id: string; readonly file: string } | null;
	readonly activity: MemberActivity;
	readonly usage: SwarmUsage;
	readonly todoProgress: { readonly done: number; readonly total: number } | null;
	/** The items behind `todoProgress`; empty for workers recorded before items were kept. */
	readonly todos: readonly MemberTodo[];
	/** Its last turn was cut short by a pause or a restart. Cleared when it starts its next turn. */
	readonly unfinishedTurn: boolean;
	/** It started a background command, which may run an external agent whose spend Vetta cannot see. */
	readonly ranBackgroundCommand: boolean;
}

/** Persisted as `swarm_member_v1`. Only general workers write files, so only they have a working copy. */
export type Member =
	| (MemberBase & {
			readonly kind: "general";
			readonly workingCopy: Extract<WorkingCopyState, { kind: "copy" | "claims" }>;
	  })
	| (MemberBase & { readonly kind: "readonly" | "verifier"; readonly workingCopy: null });

export type CopyState = Extract<WorkingCopyState, { kind: "copy" }>;

/** Updates a general worker's copy; any other member comes back unchanged. */
export function withCopy(member: Member, update: (copy: CopyState) => CopyState): Member {
	if (member.kind !== "general" || member.workingCopy.kind !== "copy") return member;
	return { ...member, workingCopy: update(member.workingCopy) };
}

// ---------------------------------------------------------------------------
// Board

export type SystemNotice =
	| { readonly kind: "all-idle" }
	| { readonly kind: "long-command"; readonly member: MemberName; readonly label: string; readonly since: number }
	| { readonly kind: "sync-conflict"; readonly member: MemberName; readonly files: readonly string[] }
	| {
			readonly kind: "landed";
			readonly member: MemberName;
			readonly landingId: string;
			readonly files: readonly string[];
			readonly verified: boolean;
			/** Not verified, though a verifier had spoken: the worker changed its copy after that. */
			readonly verdictOutdated: boolean;
	  }
	| { readonly kind: "discarded"; readonly member: MemberName; readonly landingId: string }
	/** The user restored a retired worker's discarded changes; the coordinator lands them. */
	| { readonly kind: "restored"; readonly member: MemberName; readonly landingId: string }
	| { readonly kind: "retired"; readonly member: MemberName };

interface PostBase {
	readonly seq: PostSeq;
	readonly at: number;
}

/** Persisted as `swarm_post_v1`. Posts are never edited or removed. */
export type Post =
	| (PostBase & {
			readonly source: "model";
			readonly author: Participant;
			/** As written, `all` unexpanded. */
			readonly to: readonly Recipient[];
			readonly intent: DeliveryIntent;
			readonly text: string;
	  })
	/** A turn's final reply, sent by the kernel to the askers of the work it finished. */
	| (PostBase & {
			readonly source: "auto-reply";
			readonly author: Participant;
			readonly to: readonly Asker[];
			readonly workIds: readonly WorkId[];
			readonly outcome: "done" | "failed";
			readonly text: string;
	  })
	/** Kernel facts; rendered per language by readers, so no text is stored. */
	| (PostBase & { readonly source: "system"; readonly to: readonly Participant[]; readonly notice: SystemNotice })
	/** Tells the coordinator the user messaged a worker directly. The message itself stays off the board. */
	| (PostBase & {
			readonly source: "user-directive";
			readonly to: readonly ["coordinator"];
			readonly member: MemberName;
			readonly excerpt: string;
	  });

/** Persisted as `swarm_delivery_v1`: one post for one recipient. */
export interface Delivery {
	readonly seq: PostSeq;
	readonly recipient: Participant;
	readonly rev: number;
	readonly status: "pending" | "delivered" | "void";
	/** Whether this delivery starts a turn for a recipient on standby. */
	readonly wakes: boolean;
}

/** Persisted as `swarm_work_v1`. */
export interface Work {
	readonly id: WorkId;
	readonly rev: number;
	readonly assignee: Participant;
	readonly asker: Asker;
	/** The post that asked for it. */
	readonly triggerSeq: PostSeq;
	/** Work the assignee was handling when it asked; that work stays open until this one closes. */
	readonly parents: readonly WorkId[];
	/** The user's direct message, which is not on the board. */
	readonly directive: string | null;
	readonly retry: RetryBudget;
	readonly status: "pending" | "active" | "done" | "failed" | "void";
}

/** Persisted as `swarm_landing_v1`. */
export type Landing =
	| {
			readonly kind: "landed";
			readonly id: string;
			readonly rev: number;
			readonly member: MemberName;
			readonly files: readonly string[];
			readonly verified: boolean;
			/** Not verified, though a verifier had spoken: the worker changed its copy after that. */
			readonly verdictOutdated: boolean;
			readonly at: number;
			readonly status: "applied" | "undone";
	  }
	| {
			readonly kind: "discarded";
			readonly id: string;
			readonly rev: number;
			readonly member: MemberName;
			readonly snapshotRef: string;
			readonly at: number;
			readonly status: "discarded" | "restored";
	  };

// ---------------------------------------------------------------------------
// Folded state

export interface SwarmState {
	/** Undefined before the first spawn. An ended swarm stays until the next spawn opens a new one. */
	readonly swarm: SwarmRecord | undefined;
	/** In spawn order. */
	readonly members: ReadonlyMap<MemberName, Member>;
	/** In seq order. */
	readonly posts: readonly Post[];
	readonly works: ReadonlyMap<WorkId, Work>;
	/** Keyed by `deliveryKey`. */
	readonly deliveries: ReadonlyMap<string, Delivery>;
	readonly landings: ReadonlyMap<string, Landing>;
}

export const deliveryKey = (seq: PostSeq, recipient: Participant) => `${seq}:${recipient}`;

export const EMPTY_SWARM_STATE: SwarmState = {
	swarm: undefined,
	members: new Map(),
	posts: [],
	works: new Map(),
	deliveries: new Map(),
	landings: new Map(),
};
