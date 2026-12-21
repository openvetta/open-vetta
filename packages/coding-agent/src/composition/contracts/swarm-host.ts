import type { SessionEvent } from "@vetta/runtime-core";

/**
 * What the swarm needs from the host that is not in the session (docs/swarm, phase 2): working
 * copies, usage records and browser profiles live in the host process, workers in their own
 * RuntimeHost. Every method keys on the worker's id, which the swarm owns and keeps across restarts.
 */
export interface CodingAgentSwarmHostPort {
	readonly workingCopies: CodingAgentSwarmWorkingCopyPort;
	/**
	 * Counts a worker session's usage toward its coordinator's session in the host's usage records.
	 * Call it each time the worker's handle opens; the returned function stops counting.
	 */
	reportWorkerSession(session: CodingAgentSwarmWorkerSession): () => void;
	/**
	 * Holds a persistent browser profile for the worker's whole turn. Other holders wait first come,
	 * first served; aborting `signal` gives up waiting and rejects with its reason.
	 */
	acquireBrowserProfileLease(request: CodingAgentSwarmBrowserProfileLeaseRequest): Promise<CodingAgentSwarmLease>;
	/** Who is waiting for which browser profile, so a waiting worker can show what it waits on. */
	listBrowserProfileWaits(): readonly CodingAgentSwarmBrowserProfileWait[];
	/**
	 * The agent profile `swarm_spawn` names, resolved the way the host resolves it for any session;
	 * undefined when no usable profile has this id. Read again each time the worker's session opens.
	 */
	resolveAgentProfile(agentProfileId: string): Promise<CodingAgentSwarmAgentProfile | undefined>;
}

/** What a worker takes from an agent profile: its persona prompt and the abilities it may use. */
export interface CodingAgentSwarmAgentProfile {
	readonly name: string;
	/** Added to the worker's prompt, before the swarm's own section. */
	readonly systemPrompt: string;
	/** Skill names the worker may use; null follows the coordinator's. */
	readonly skills: readonly string[] | null;
	/** MCP server names the worker may use; null follows the coordinator's. */
	readonly mcpServers: readonly string[] | null;
}

export interface CodingAgentSwarmWorkerSession {
	readonly coordinatorSessionId: string;
	readonly workerSessionId: string;
	subscribe(listener: (event: SessionEvent) => void): () => void;
}

export interface CodingAgentSwarmBrowserProfileLeaseRequest {
	readonly holder: string;
	/** The browser automation namespace the profile belongs to. */
	readonly namespace: string;
	readonly profileId: string;
	readonly signal?: AbortSignal;
}

export interface CodingAgentSwarmBrowserProfileWait {
	readonly holder: string;
	readonly namespace: string;
	readonly profileId: string;
	readonly since: number;
}

/** Releasing twice is harmless. */
export interface CodingAgentSwarmLease {
	release(): void;
}

/**
 * A worker's own copy of the coordinator's directory (ADR-0181). Paths in results are relative to
 * the coordinator's directory, with `/` separators. Mutating calls run one at a time in the host.
 */
export interface CodingAgentSwarmWorkingCopyPort {
	/** Opens the worker's copy, or returns the one already open for it. */
	open(input: { readonly workerId: string; readonly coordinatorCwd: string }): Promise<CodingAgentSwarmWorkspace>;
	/** Brings the coordinator's latest state into the copy; conflicts stay in the copy. */
	sync(workerId: string): Promise<CodingAgentSwarmSyncResult>;
	/** Syncs, then writes the copy's changes to the coordinator's directory when nothing conflicts. */
	land(workerId: string): Promise<CodingAgentSwarmLandResult>;
	/** Puts back the coordinator's files as they were before a landing; the copy keeps its changes. */
	undo(
		workerId: string,
		landingId: string,
		options?: { readonly force?: boolean },
	): Promise<CodingAgentSwarmUndoResult>;
	/**
	 * What the copy would land: a hash that changes whenever the worker's changes do, and equals the
	 * hash right after opening (or after a landing) exactly when nothing is waiting to land; and how
	 * many files that is.
	 */
	measure(workerId: string): Promise<{ readonly hash: string; readonly files: number }>;
	/** Snapshots the copy, then removes it. */
	discard(workerId: string): Promise<void>;
	/** Brings a discarded copy back at its old place, ready to land. */
	restore(workerId: string): Promise<CodingAgentSwarmWorkspace>;
	/** Deletes the copy, its snapshot and its landing records for good. */
	forget(workerId: string): Promise<void>;
}

export type CodingAgentSwarmWorkspace =
	| {
			readonly kind: "copy";
			readonly copyKind: "git-worktree" | "clone";
			/** The worker's working directory inside the copy. */
			readonly cwd: string;
	  }
	/** No copy can be made here; the worker shares the coordinator's directory under write claims. */
	| {
			readonly kind: "claims";
			readonly reason: "no-cheap-clone" | "git-unavailable" | "unborn-repository" | "copies-inside-directory";
	  };

export type CodingAgentSwarmSyncConflict =
	| { readonly path: string; readonly kind: "text" }
	/** The worker's own version is kept at `copyVersion` (null when the worker deleted the file). */
	| { readonly path: string; readonly kind: "whole-file"; readonly copyVersion: string | null };

export type CodingAgentSwarmSyncResult =
	| { readonly status: "synced"; readonly updated: readonly string[] }
	| { readonly status: "conflicted"; readonly conflicts: readonly CodingAgentSwarmSyncConflict[] };

export type CodingAgentSwarmLandResult =
	/** `landingId` is null when the copy had no changes. */
	| { readonly status: "landed"; readonly files: readonly string[]; readonly landingId: string | null }
	/** The coordinator changed these files since the last sync; nothing was written. */
	| { readonly status: "retry"; readonly files: readonly string[] }
	| { readonly status: "conflicted"; readonly conflicts: readonly CodingAgentSwarmSyncConflict[] };

export type CodingAgentSwarmUndoResult =
	| { readonly status: "unavailable" }
	/** These files changed after the landing; nothing was touched. */
	| { readonly status: "changed"; readonly files: readonly string[] }
	| { readonly status: "undone"; readonly files: readonly string[] };
