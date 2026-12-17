import { execFile } from "node:child_process";
import { randomUUID } from "node:crypto";
import { mkdir, readdir, readFile, rename, rm, stat } from "node:fs/promises";
import { dirname, join, relative, sep } from "node:path";
import { promisify } from "node:util";
import { type CopyBackend, type CopyState, type FileVersion, writeVersion } from "./backend.js";

/**
 * Copies of a directory that is not a git repository are copy-on-write clones
 * (ADR-0181): `cp -c` on APFS, `cp --reflink=always` on Linux. Every frozen state is
 * another clone under the copy's storage directory, so a clone costs metadata only
 * until one side changes a file.
 */

const run = promisify(execFile);

/** Whether `dir` can be cloned into `root` without copying file contents. */
export async function canCloneCheaply(platform: NodeJS.Platform, dir: string, root: string): Promise<boolean> {
	if (platform !== "darwin" && platform !== "linux") return false;
	if ((await stat(dir)).dev !== (await stat(root)).dev) return false;
	// `cp -c` falls back to a full copy without saying so; only APFS clones.
	if (platform === "darwin") return (await filesystemOf(dir)) === "apfs";
	// `cp --reflink=always` fails outright where the filesystem cannot clone.
	return true;
}

/** Clone `from` to `to`, which must not exist. Throws when the platform cannot clone. */
export async function cloneDirectory(platform: NodeJS.Platform, from: string, to: string): Promise<void> {
	await mkdir(dirname(to), { recursive: true });
	const flags = platform === "darwin" ? ["-c", "-R", "-p"] : ["--reflink=always", "-R", "-p"];
	try {
		await run("cp", [...flags, from, to], { windowsHide: true });
	} catch (error) {
		await rm(to, { recursive: true, force: true });
		throw error;
	}
}

export function cloneBackend(
	clone: (from: string, to: string) => Promise<void>,
	state: CopyState,
	storage: string,
): CopyBackend {
	const discardedPath = join(storage, "discarded");
	const freeze = async (dir: string) => {
		const frozen = join(storage, "trees", randomUUID());
		await clone(dir, frozen);
		return frozen;
	};
	return {
		freezeCoordinator: () => freeze(state.coordinatorDir),
		freezeCopy: () => freeze(state.path),
		async changed(from, to) {
			const [before, after] = await Promise.all([listFiles(from), listFiles(to)]);
			const paths = new Set([...before.keys(), ...after.keys()]);
			const changed: string[] = [];
			for (const path of paths) {
				const a = before.get(path);
				const b = after.get(path);
				if (!a || !b || a.size !== b.size || a.executable !== b.executable) {
					changed.push(path);
					continue;
				}
				// Clones keep modification times; only an edit moves one.
				if (a.mtimeMs === b.mtimeMs) continue;
				const [x, y] = await Promise.all([readFile(join(from, path)), readFile(join(to, path))]);
				if (!x.equals(y)) changed.push(path);
			}
			return changed.sort();
		},
		async read(frozen, path) {
			const target = join(frozen, path);
			try {
				const info = await stat(target);
				if (!info.isFile()) return null;
				return { content: await readFile(target), executable: (info.mode & 0o111) !== 0 };
			} catch {
				return null;
			}
		},
		async adoptBase(frozen) {
			if (frozen !== state.base) await rm(state.base, { recursive: true, force: true });
			return frozen;
		},
		async release(frozen) {
			if (frozen !== state.base) await rm(frozen, { recursive: true, force: true });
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

/** Regular files under `root` by `/`-separated relative path. Symlinks are not followed or listed. */
async function listFiles(root: string): Promise<Map<string, FileInfo>> {
	const files = new Map<string, FileInfo>();
	const walk = async (dir: string): Promise<void> => {
		for (const entry of await readdir(dir, { withFileTypes: true })) {
			const full = join(dir, entry.name);
			if (entry.isDirectory()) {
				await walk(full);
			} else if (entry.isFile()) {
				const info = await stat(full);
				files.set(relative(root, full).split(sep).join("/"), {
					size: info.size,
					mtimeMs: info.mtimeMs,
					executable: (info.mode & 0o111) !== 0,
				});
			}
		}
	};
	await walk(root);
	return files;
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
