import { chmod, mkdir, rm, stat, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import type { WorkingCopyKind } from "./types.js";

/** A file's content and executable bit; null stands for "absent". */
export interface FileVersion {
	readonly content: Buffer;
	readonly executable: boolean;
}

/**
 * What a copy is persisted as. `base` is the coordinator's state the copy last took
 * in: a tree id for a git worktree, a frozen clone directory for a clone.
 */
export interface CopyState {
	readonly version: 1;
	readonly id: string;
	readonly kind: WorkingCopyKind;
	readonly coordinatorDir: string;
	readonly path: string;
	readonly cwd: string;
	readonly status: "open" | "discarded";
	readonly base: string;
	/** Git only: the commit the discarded copy's files were kept in, and the HEAD it sat on. */
	readonly discarded?: { readonly commit: string; readonly head: string };
}

/**
 * The two ways to keep a copy (ADR-0181). A frozen state is an id the backend can
 * read files from later, whatever happens to the live directories meanwhile.
 */
export interface CopyBackend {
	freezeCoordinator(): Promise<string>;
	freezeCopy(): Promise<string>;
	/** Files that differ between two frozen states. Symlinks and submodules are never listed. */
	changed(from: string, to: string): Promise<string[]>;
	read(frozen: string, path: string): Promise<FileVersion | null>;
	/** Keep `frozen` as the new base; returns the value to persist. The old base may go. */
	adoptBase(frozen: string): Promise<string>;
	/** Let go of a frozen state that did not become the base. */
	release(frozen: string): Promise<void>;
	/** A base with some files replaced (null deletes); returns the value to persist. */
	patchBase(files: ReadonlyArray<{ readonly path: string; readonly version: FileVersion | null }>): Promise<string>;
	/** Keep the copy's files, then remove the copy. Returns the state to persist. */
	discard(): Promise<CopyState>;
	/** Put a discarded copy back at its path with its files uncommitted. Returns the state to persist. */
	restore(): Promise<CopyState>;
	/** Remove the copy and everything kept for it outside the storage directory. */
	remove(): Promise<void>;
}

/** Write a version into a live directory, or delete the file when the version is null. */
export async function writeVersion(root: string, path: string, version: FileVersion | null): Promise<void> {
	const target = join(root, path);
	if (version === null) {
		await rm(target, { force: true });
		return;
	}
	await mkdir(dirname(target), { recursive: true });
	await writeFile(target, version.content);
	const mode = (await stat(target)).mode & 0o777;
	const next = version.executable ? mode | 0o111 : mode & ~0o111;
	if (next !== mode) await chmod(target, next);
}

export function sameVersion(a: FileVersion | null, b: FileVersion | null): boolean {
	if (a === null || b === null) return a === b;
	return a.executable === b.executable && a.content.equals(b.content);
}

/** Git's own test: a NUL byte in the first 8000 bytes. */
export function looksBinary(content: Buffer): boolean {
	return content.subarray(0, 8000).includes(0);
}
