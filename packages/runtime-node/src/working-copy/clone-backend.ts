import { execFile } from "node:child_process";
import { randomUUID } from "node:crypto";
import type { Dirent } from "node:fs";
import { lstat, mkdir, readdir, readFile, rename, rm, stat, utimes } from "node:fs/promises";
import { dirname, join } from "node:path";
import { promisify } from "node:util";
import { type CopyBackend, type CopyState, type FileVersion, writeVersion } from "./backend.js";

/**
 * Copies of a directory that is not a git repository are copy-on-write clones
 * (ADR-0181): `cp -c` on APFS, `cp --reflink=always` on Linux. The base is a second
 * clone, without dependency directories. A frozen state is only what differs from
 * the base, with the contents of those files, so looking at a copy costs a walk of
 * both trees rather than another clone.
 */

/**
 * Dependencies and caches a command can bring back. The worker's copy has them, so its commands run at
 * once, but they are not compared, synced or landed, as in a repository where git ignores them. They are
 * usually most of the files.
 */
const DERIVED_DIRECTORIES: ReadonlySet<string> = new Set(["node_modules", ".venv", "__pycache__"]);

/** `cp` processes at once: cloning is metadata work that one process does one file at a time. */
const CLONE_PROCESSES = 4;
/** Sources per `cp` call, well under the argument length limit. */
const CLONE_BATCH = 200;

/** This runs in the host's main process: few enough calls at once that their results never hold the event loop. */
const WALK_WORKERS = 6;
const WALK_BATCH = 16;

const run = promisify(execFile);

/** Clones files and directories into the existing directory `into`. Throws when the platform cannot clone. */
export type CloneEntries = (sources: readonly string[], into: string) => Promise<void>;

/** Whether `dir` can be cloned into `root` without copying file contents. */
export async function canCloneCheaply(platform: NodeJS.Platform, dir: string, root: string): Promise<boolean> {
	if (platform !== "darwin" && platform !== "linux") return false;
	if ((await stat(dir)).dev !== (await stat(root)).dev) return false;
	// `cp -c` falls back to a full copy without saying so; only APFS clones.
	if (platform === "darwin") return (await filesystemOf(dir)) === "apfs";
	// `cp --reflink=always` fails outright where the filesystem cannot clone.
	return true;
}

export function platformCloneEntries(platform: NodeJS.Platform): CloneEntries {
	const flags = platform === "darwin" ? ["-c", "-R", "-p"] : ["--reflink=always", "-R", "-p"];
	return async (sources, into) => {
		await run("cp", [...flags, ...sources, `${into}/`], { windowsHide: true });
	};
}

/**
 * Clones `dir` twice: the base without dependency directories, then the worker's copy from that base plus
 * those directories. The copy comes from the base, so an edit the user makes meanwhile cannot read as the
 * worker's.
 */
export async function openClones(clone: CloneEntries, dir: string, base: string, copy: string): Promise<void> {
	const derived = await cloneWithoutDerived(clone, dir, base);
	await cloneWithoutDerived(clone, base, copy);
	await runLimited(
		derived.map((path) => async () => {
			const into = join(copy, dirname(path));
			await mkdir(into, { recursive: true });
			await clone([join(dir, path)], into);
		}),
	);
}

/** Clones `from` to `to` in a few parts at a time; returns the dependency directories it left out, relative. */
async function cloneWithoutDerived(clone: CloneEntries, from: string, to: string): Promise<string[]> {
	const derived = new Set<string>();
	const children = new Map<string, readonly Dirent[]>();
	/** Directories that cannot be cloned whole: the root, and every one above a left-out directory. */
	const split = new Set([""]);
	const scan = async (dir: string): Promise<void> => {
		const entries = await readdir(join(from, dir), { withFileTypes: true });
		children.set(dir, entries);
		await Promise.all(
			entries.map(async (entry) => {
				if (!entry.isDirectory()) return;
				const path = childPath(dir, entry.name);
				if (!DERIVED_DIRECTORIES.has(entry.name)) return scan(path);
				derived.add(path);
				for (let parent = dir; parent; parent = parentPath(parent)) split.add(parent);
			}),
		);
	};
	await scan("");
	const work: Array<() => Promise<void>> = [];
	// Parents sort before their children, so a directory exists before anything goes into it.
	for (const dir of [...split].sort()) {
		const target = join(to, dir);
		await mkdir(target, { recursive: true });
		const whole = (children.get(dir) ?? [])
			.map((entry) => childPath(dir, entry.name))
			.filter((path) => !split.has(path) && !derived.has(path))
			.map((path) => join(from, path));
		const size = Math.min(CLONE_BATCH, Math.ceil(whole.length / CLONE_PROCESSES));
		for (let at = 0; at < whole.length; at += size) {
			const batch = whole.slice(at, at + size);
			work.push(() => clone(batch, target));
		}
	}
	await runLimited(work);
	return [...derived];
}

function childPath(dir: string, name: string): string {
	return dir ? `${dir}/${name}` : name;
}

function parentPath(path: string): string {
	return path.slice(0, Math.max(0, path.lastIndexOf("/")));
}

/** Settles only once nothing is running any more, so a caller can clean up after a failure. */
async function runLimited(work: ReadonlyArray<() => Promise<void>>): Promise<void> {
	const errors: unknown[] = [];
	let next = 0;
	const worker = async (): Promise<void> => {
		while (next < work.length && errors.length === 0) {
			await work[next++]?.().catch((error: unknown) => errors.push(error));
		}
	};
	await Promise.all(Array.from({ length: CLONE_PROCESSES }, worker));
	if (errors.length > 0) throw errors[0];
}

/** What changed against the base; null stands for a deleted file. */
type Changes = ReadonlyMap<string, FileInfo | null>;

export function cloneBackend(state: CopyState, storage: string): CopyBackend {
	const discardedPath = join(storage, "discarded");
	const frozenStates = new Map<string, Changes>();
	const changesOf = (frozen: string): Changes => {
		const changes = frozenStates.get(frozen);
		if (!changes) throw new Error(`Not a frozen state of working copy ${state.id}: ${frozen}`);
		return changes;
	};
	const freeze = async (dir: string): Promise<string> => {
		const frozen = join(storage, "trees", randomUUID());
		await mkdir(frozen, { recursive: true });
		const [before, after] = await Promise.all([listFiles(state.base), listFiles(dir)]);
		const changes = new Map<string, FileInfo | null>();
		for (const path of before.keys()) if (!after.has(path)) changes.set(path, null);
		for (const [path, info] of after) {
			const base = before.get(path);
			const sameShape = base?.size === info.size && base.executable === info.executable;
			// Clones keep modification times; only an edit moves one.
			if (sameShape && base.mtimeMs === info.mtimeMs) continue;
			const content = await unlessGone(readFile(join(dir, path)));
			if (content === null) {
				if (base) changes.set(path, null);
				continue;
			}
			if (sameShape && content.equals(await readFile(join(state.base, path)))) continue;
			await writeVersion(frozen, path, { content, executable: info.executable });
			changes.set(path, info);
		}
		frozenStates.set(frozen, changes);
		return frozen;
	};
	return {
		freezeCoordinator: () => freeze(state.coordinatorDir),
		freezeCopy: () => freeze(state.path),
		async changed(from, to) {
			if (from !== state.base) throw new Error("A clone's frozen states only compare against its base");
			return [...changesOf(to).keys()].sort();
		},
		async read(frozen, path) {
			const change = frozen === state.base ? undefined : changesOf(frozen).get(path);
			if (change === null) return null;
			const target = join(change ? frozen : state.base, path);
			try {
				const info = await stat(target);
				if (!info.isFile()) return null;
				return { content: await readFile(target), executable: (info.mode & 0o111) !== 0 };
			} catch {
				return null;
			}
		},
		// In place, so it can stop halfway. By now both sides hold every version written here, so what is
		// missing reads as the same change on both and the next sync takes it in.
		async adoptBase(frozen) {
			const changes = [...changesOf(frozen)];
			for (const [path, info] of changes) if (!info) await rm(join(state.base, path), { force: true });
			for (const [path, info] of changes) {
				if (!info) continue;
				const target = join(state.base, path);
				// A directory whose files were all deleted may still stand where a file goes now.
				await rm(target, { recursive: true, force: true });
				await mkdir(dirname(target), { recursive: true });
				await rename(join(frozen, path), target);
				await utimes(target, info.mtimeMs / 1000, info.mtimeMs / 1000);
			}
			await rm(frozen, { recursive: true, force: true });
			return state.base;
		},
		async release(frozen) {
			await rm(frozen, { recursive: true, force: true });
		},
		async patchBase(files: ReadonlyArray<{ readonly path: string; readonly version: FileVersion | null }>) {
			for (const file of files) await writeVersion(state.base, file.path, file.version);
			return state.base;
		},
		async discard() {
			await rm(discardedPath, { recursive: true, force: true });
			await rename(state.path, discardedPath);
			return { ...state, status: "discarded" };
		},
		async restore() {
			await mkdir(dirname(state.path), { recursive: true });
			await rename(discardedPath, state.path);
			return { ...state, status: "open" };
		},
		async remove() {
			await rm(state.path, { recursive: true, force: true });
		},
	};
}

interface FileInfo {
	readonly size: number;
	readonly mtimeMs: number;
	readonly executable: boolean;
}

/**
 * Regular files under `root` by `/`-separated relative path, without dependency directories. Symlinks are
 * not followed or listed.
 */
async function listFiles(root: string): Promise<Map<string, FileInfo>> {
	const files = new Map<string, FileInfo>();
	const dirs = [""];
	let reading = 0;
	const worker = async (): Promise<void> => {
		// Another worker may still be about to find more directories.
		while (dirs.length > 0 || reading > 0) {
			const dir = dirs.pop();
			if (dir === undefined) {
				await new Promise((resolve) => setImmediate(resolve));
				continue;
			}
			reading++;
			try {
				const found: string[] = [];
				for (const entry of (await unlessGone(readdir(join(root, dir), { withFileTypes: true }))) ?? []) {
					const path = childPath(dir, entry.name);
					if (entry.isFile()) found.push(path);
					else if (entry.isDirectory() && !DERIVED_DIRECTORIES.has(entry.name)) dirs.push(path);
				}
				for (let at = 0; at < found.length; at += WALK_BATCH) {
					await Promise.all(
						found.slice(at, at + WALK_BATCH).map(async (path) => {
							const info = await unlessGone(lstat(join(root, path)));
							if (!info) return;
							const executable = (info.mode & 0o111) !== 0;
							files.set(path, { size: info.size, mtimeMs: info.mtimeMs, executable });
						}),
					);
				}
			} finally {
				reading--;
			}
		}
	};
	await Promise.all(Array.from({ length: WALK_WORKERS }, worker));
	return files;
}

/** A running command may delete what was just listed; that reads as deleted rather than as a failure. */
async function unlessGone<T>(operation: Promise<T>): Promise<T | null> {
	try {
		return await operation;
	} catch (error) {
		if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
		throw error;
	}
}

/** The filesystem type of the mount `dir` is on, as `mount` names it (`apfs`, `hfs`, ...). */
async function filesystemOf(dir: string): Promise<string | undefined> {
	const device = (await stat(dir)).dev;
	let mountPoint = dir;
	while (dirname(mountPoint) !== mountPoint && (await stat(dirname(mountPoint))).dev === device) {
		mountPoint = dirname(mountPoint);
	}
	const { stdout } = await run("/sbin/mount", [], { windowsHide: true });
	for (const line of stdout.split("\n")) {
		const match = / on (.+) \(([^,)]+)/.exec(line);
		if (match?.[1] === mountPoint) return match[2];
	}
	return undefined;
}
