/**
 * Working copies for swarm workers (ADR-0181): a worker that writes files works in
 * its own copy of the coordinator's directory, and only the coordinator lands those
 * changes back. Every path in a result is relative to the coordinator's directory,
 * with `/` separators.
 */

/** How the copy was made, decided by the directory and never by a model. */
export type WorkingCopyKind = "git-worktree" | "clone";

export interface WorkingCopy {
	readonly id: string;
	readonly kind: WorkingCopyKind;
	/** The directory changes land in: the repository's top level, or the cloned directory. */
	readonly coordinatorDir: string;
	/** The copy's top level. */
	readonly path: string;
	/** Where in the copy the directory the copy was opened for lives; the worker's cwd. */
	readonly cwd: string;
	readonly status: "open" | "discarded";
}

/** Why no copy could be made; the worker shares the directory under write claims instead. */
export type UseClaimsReason =
	/** Not a git repository, and the directory cannot be cloned cheaply (other volume, no clone support). */
	| "no-cheap-clone"
	/** No git executable: copies cannot be merged back. */
	| "git-unavailable"
	/** A git repository without a commit to check out. */
	| "unborn-repository"
	/** The directory holds the place copies are kept (a home directory, say). */
	| "copies-inside-directory";

export type OpenResult =
	| { readonly kind: "copy"; readonly copy: WorkingCopy }
	| { readonly kind: "use-claims"; readonly reason: UseClaimsReason };

export type SyncConflict =
	/** Both sides changed the text; the copy holds conflict markers until the worker resolves them. */
	| { readonly path: string; readonly kind: "text" }
	/**
	 * Both sides changed a file that cannot be merged line by line (binary, or deleted on
	 * one side). The copy now has the coordinator's version; the worker's own version is
	 * kept at `copyVersion` (null when the worker had deleted it) for it to put back.
	 */
	| { readonly path: string; readonly kind: "whole-file"; readonly copyVersion: string | null };

export type SyncResult =
	| { readonly status: "synced"; readonly updated: readonly string[] }
	| { readonly status: "conflicted"; readonly conflicts: readonly SyncConflict[] };

export type MergeBackResult =
	/** Written to the coordinator's directory as uncommitted changes. `landingId` is null when nothing changed. */
	| { readonly status: "landed"; readonly files: readonly string[]; readonly landingId: string | null }
	/** The coordinator's copy of these files changed since the last sync; nothing was written. */
	| { readonly status: "retry"; readonly files: readonly string[] }
	/** The copy still has unresolved conflict markers in these files; nothing was written. */
	| { readonly status: "conflicted"; readonly conflicts: readonly SyncConflict[] };

export type LandResult = MergeBackResult;

export type UndoResult =
	| { readonly status: "unavailable" }
	/** These files changed after the landing; nothing was touched. Pass `force` to overwrite them. */
	| { readonly status: "changed"; readonly files: readonly string[] }
	| { readonly status: "undone"; readonly files: readonly string[] };

/**
 * The service the swarm kernel drives (phase 2). Mutating calls run one at a time,
 * so no two landings overlap.
 */
export interface WorkingCopyPort {
	/** Open a copy of `dir` under `id`, or return the one already open under it. */
	open(input: { readonly id: string; readonly dir: string }): Promise<OpenResult>;
	get(id: string): Promise<WorkingCopy | undefined>;
	/** Bring the coordinator's latest state into the copy. Conflicts stay in the copy. */
	sync(id: string): Promise<SyncResult>;
	/** Write the copy's changes to the coordinator's directory, if nobody touched them there since the last sync. */
	mergeBack(id: string): Promise<MergeBackResult>;
	/** `sync`, then `mergeBack` when the sync had no conflict. */
	land(id: string): Promise<LandResult>;
	/** Put back the coordinator's files as they were before a landing. The copy keeps its changes. */
	undo(id: string, landingId: string, options?: { readonly force?: boolean }): Promise<UndoResult>;
	/**
	 * What the copy would land: a hash of the files it changed since it last took in the
	 * coordinator's state, with their contents, and how many there are. The hash equals that
	 * of a fresh copy exactly when nothing is waiting to land.
	 */
	measure(id: string): Promise<CopyMeasure>;
	/** Snapshot the copy, then remove it. */
	discard(id: string): Promise<WorkingCopy>;
	/** Bring a discarded copy back at its old path, its changes uncommitted, ready to land. */
	restore(id: string): Promise<WorkingCopy>;
	/** Delete the copy, its snapshot and its landing records for good. */
	forget(id: string): Promise<void>;
	/**
	 * Forget every copy unused for `idleMs` that holds no work: discarded, or with nothing waiting to
	 * land. One that has changes, or cannot be measured, stays. `open` under a forgotten id makes the
	 * same copy again at the same path. Returns the forgotten ids.
	 */
	prune(idleMs: number): Promise<readonly string[]>;
}

/** What a copy would land: a hash of those changes and how many files they touch. */
export interface CopyMeasure {
	readonly hash: string;
	readonly files: number;
}
