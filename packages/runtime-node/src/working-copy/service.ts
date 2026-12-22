import { createHash, randomUUID } from "node:crypto";
import { existsSync } from "node:fs";
import { mkdir, mkdtemp, readdir, readFile, realpath, rename, rm, stat, utimes, writeFile } from "node:fs/promises";
import { basename, isAbsolute, join, relative } from "node:path";
import {
	type CopyBackend,
	type CopyState,
	type FileVersion,
	looksBinary,
	sameVersion,
	writeVersion,
} from "./backend.js";
import { type CloneEntries, canCloneCheaply, cloneBackend, openClones, platformCloneEntries } from "./clone-backend.js";
import { Git } from "./git.js";
import { findRepository, gitBackend, openGitCopy } from "./git-backend.js";
import type {
	CopyMeasure,
	MergeBackResult,
	OpenResult,
	SyncConflict,
	SyncResult,
	UndoResult,
	WorkingCopy,
	WorkingCopyPort,
} from "./types.js";

export interface WorkingCopyServiceOptions {
	/** Where copies, their frozen states, snapshots and landing records live. */
	readonly root: string;
	/** The git executable to run; null when there is none. Read on every open. */
	readonly resolveGit: () => Promise<string | null>;
	readonly platform?: NodeJS.Platform;
	/** Clones files and directories copy-on-write into a directory. Defaults to the platform's `cp`. */
	readonly cloneEntries?: CloneEntries;
}

/** Conflict markers carry these labels, so a leftover one is recognizable as ours. */
const COPY_LABEL = "working-copy";
const COORDINATOR_LABEL = "coordinator";
const LEFTOVER_MARKER = new RegExp(`^(?:${"<".repeat(7)} ${COPY_LABEL}|${">".repeat(7)} ${COORDINATOR_LABEL})$`, "m");

const SAFE_ID = /^[A-Za-z0-9][A-Za-z0-9._-]*$/;

interface LandingFile {
	readonly path: string;
	/** Whether the coordinator had the file before the landing; its content is stored next to the record. */
	readonly existed: boolean;
	readonly executable: boolean;
	/** Content id of what the landing wrote; null when it deleted the file. */
	readonly after: string | null;
}

interface LandingRecord {
	readonly id: string;
	readonly at: number;
	readonly files: readonly LandingFile[];
	readonly status: "landed" | "undone";
}

/**
 * The landing protocol of ADR-0181 over git worktrees and clones alike: sync the
 * coordinator's latest state into the copy (conflicts stay in the copy), then write
 * the copy's changes back as uncommitted changes, one landing at a time, each one
 * undoable. The coordinator's directory never receives a conflict marker.
 */
export class WorkingCopyService implements WorkingCopyPort {
	private readonly platform: NodeJS.Platform;
	private readonly clone: CloneEntries;
	private tail: Promise<unknown> = Promise.resolve();

	constructor(private readonly options: WorkingCopyServiceOptions) {
		this.platform = options.platform ?? process.platform;
		this.clone = options.cloneEntries ?? platformCloneEntries(this.platform);
	}

	open(input: { readonly id: string; readonly dir: string }): Promise<OpenResult> {
		return this.serial(() => this.openNow(input.id, input.dir));
	}

	async get(id: string): Promise<WorkingCopy | undefined> {
		const state = await this.load(id);
		return state ? toWorkingCopy(state) : undefined;
	}

	sync(id: string): Promise<SyncResult> {
		return this.serial(async () => this.syncNow(await this.openState(id)));
	}

	mergeBack(id: string): Promise<MergeBackResult> {
		return this.serial(async () => this.mergeBackNow(await this.openState(id)));
	}

	land(id: string): Promise<MergeBackResult> {
		return this.serial(async () => {
			const synced = await this.syncNow(await this.openState(id));
			if (synced.status === "conflicted") return synced;
			return this.mergeBackNow(await this.openState(id));
		});
	}

	undo(id: string, landingId: string, options?: { readonly force?: boolean }): Promise<UndoResult> {
		return this.serial(() => this.undoNow(id, landingId, options?.force === true));
	}

	measure(id: string): Promise<CopyMeasure> {
		return this.serial(async () => {
			const measure = await this.measureNow(await this.openState(id));
			await this.touch(id);
			return measure;
		});
	}

	discard(id: string): Promise<WorkingCopy> {
		return this.serial(async () => {
			const state = await this.openState(id);
			const next = await (await this.backend(state)).discard();
			await this.save(next);
			return toWorkingCopy(next);
		});
	}

	restore(id: string): Promise<WorkingCopy> {
		return this.serial(async () => {
			const state = await this.load(id);
			if (state?.status !== "discarded") throw new Error(`Working copy ${id} is not discarded`);
			if (existsSync(state.path)) throw new Error(`Something is already at ${state.path}`);
			const next = await (await this.backend(state)).restore();
			await this.save(next);
			return toWorkingCopy(next);
		});
	}

	forget(id: string): Promise<void> {
		return this.serial(() => this.forgetNow(id));
	}

	async prune(idleMs: number): Promise<readonly string[]> {
		const ids = await readdir(this.options.root).catch((): string[] => []);
		const forgotten: string[] = [];
		// One queue entry per copy, so a landing never waits for the whole sweep.
		for (const id of ids.filter((name) => SAFE_ID.test(name))) {
			const gone = await this.serial(() => this.pruneNow(id, idleMs)).catch(() => false);
			if (gone) forgotten.push(id);
		}
		return forgotten;
	}

	private async pruneNow(id: string, idleMs: number): Promise<boolean> {
		const used = await stat(this.stateFile(id));
		if (Date.now() - used.mtimeMs < idleMs) return false;
		const state = await this.load(id);
		if (!state || (state.status === "open" && (await this.measureNow(state)).files > 0)) return false;
		await this.forgetNow(id);
		return true;
	}

	private async forgetNow(id: string): Promise<void> {
		const state = await this.load(id);
		if (state) await (await this.backend(state)).remove();
		await rm(this.storage(id), { recursive: true, force: true });
	}

	private async measureNow(state: CopyState): Promise<CopyMeasure> {
		const backend = await this.backend(state);
		const copy = await backend.freezeCopy();
		try {
			const hash = createHash("sha1");
			const files = (await backend.changed(state.base, copy)).sort();
			for (const path of files) {
				const version = await backend.read(copy, path);
				hash.update(`${path}\0${version ? `${version.executable ? "x" : "-"}${contentId(version)}` : "-"}\0`);
			}
			return { hash: hash.digest("hex"), files: files.length };
		} finally {
			await backend.release(copy);
		}
	}

	private stateFile(id: string): string {
		return join(this.storage(id), "state.json");
	}

	/** The state file's modification time is when the copy was last used. */
	private async touch(id: string): Promise<void> {
		const now = new Date();
		await utimes(this.stateFile(id), now, now);
	}

	private serial<T>(work: () => Promise<T>): Promise<T> {
		const next = this.tail.then(work, work);
		this.tail = next.catch(() => {});
		return next;
	}

	private async openNow(id: string, dir: string): Promise<OpenResult> {
		const existing = await this.load(id);
		if (existing) {
			await this.touch(id);
			return { kind: "copy", copy: toWorkingCopy(existing) };
		}
		const executable = await this.options.resolveGit();
		if (!executable) return { kind: "use-claims", reason: "git-unavailable" };
		const git = new Git(executable);
		const realDir = await realpath(dir);
		const storage = this.storage(id);
		await mkdir(storage, { recursive: true });
		try {
			const repository = await findRepository(git, realDir);
			// A copy inside the directory it copies would copy itself on every sync.
			if (isInside(repository?.toplevel ?? realDir, await realpath(storage))) {
				await rm(storage, { recursive: true, force: true });
				return { kind: "use-claims", reason: "copies-inside-directory" };
			}
			if (repository) {
				if (!repository.head) {
					await rm(storage, { recursive: true, force: true });
					return { kind: "use-claims", reason: "unborn-repository" };
				}
				const path = join(storage, basename(repository.toplevel));
				const cwd = join(path, relative(repository.toplevel, realDir));
				const state = await openGitCopy(git, { ...repository, head: repository.head }, { id, path, cwd, storage });
				await this.save(state);
				return { kind: "copy", copy: toWorkingCopy(state) };
			}
			if (!this.options.cloneEntries && !(await canCloneCheaply(this.platform, realDir, storage))) {
				await rm(storage, { recursive: true, force: true });
				return { kind: "use-claims", reason: "no-cheap-clone" };
			}
			const base = join(storage, "trees", randomUUID());
			const path = join(storage, basename(realDir));
			try {
				await openClones(this.clone, realDir, base, path);
			} catch {
				await rm(storage, { recursive: true, force: true });
				return { kind: "use-claims", reason: "no-cheap-clone" };
			}
			const state: CopyState = {
				version: 1,
				id,
				kind: "clone",
				coordinatorDir: realDir,
				path,
				cwd: path,
				status: "open",
				base,
			};
			await this.save(state);
			return { kind: "copy", copy: toWorkingCopy(state) };
		} catch (error) {
			await rm(storage, { recursive: true, force: true });
			throw error;
		}
	}

	private async syncNow(state: CopyState): Promise<SyncResult> {
		const backend = await this.backend(state);
		const coordinator = await backend.freezeCoordinator();
		const copy = await backend.freezeCopy();
		try {
			const theirs = await backend.changed(state.base, coordinator);
			const ours = new Set(await backend.changed(state.base, copy));
			const updated: string[] = [];
			const conflicts: SyncConflict[] = [];
			for (const path of theirs) {
				const coordinatorVersion = await backend.read(coordinator, path);
				if (!ours.has(path)) {
					await writeVersion(state.path, path, coordinatorVersion);
					updated.push(path);
					continue;
				}
				const copyVersion = await backend.read(copy, path);
				if (sameVersion(copyVersion, coordinatorVersion)) continue;
				const baseVersion = await backend.read(state.base, path);
				const merged = await this.mergeText(state, baseVersion, copyVersion, coordinatorVersion);
				if (merged) {
					await writeVersion(state.path, path, merged.version);
					if (merged.conflicted) conflicts.push({ path, kind: "text" });
					else updated.push(path);
					continue;
				}
				// Not mergeable line by line: the coordinator's version wins in the copy until the worker puts its own back.
				const aside = copyVersion ? join(this.storage(state.id), "aside", path) : null;
				if (aside) await writeVersion(join(this.storage(state.id), "aside"), path, copyVersion);
				await writeVersion(state.path, path, coordinatorVersion);
				conflicts.push({ path, kind: "whole-file", copyVersion: aside });
			}
			await this.save({ ...state, base: await backend.adoptBase(coordinator) });
			return conflicts.length > 0 ? { status: "conflicted", conflicts } : { status: "synced", updated };
		} catch (error) {
			await backend.release(coordinator);
			throw error;
		} finally {
			await backend.release(copy);
		}
	}

	private async mergeBackNow(state: CopyState): Promise<MergeBackResult> {
		const backend = await this.backend(state);
		const copy = await backend.freezeCopy();
		let adopted = false;
		try {
			const files = await backend.changed(state.base, copy);
			const versions = new Map<string, FileVersion | null>();
			const unresolved: SyncConflict[] = [];
			for (const path of files) {
				const version = await backend.read(copy, path);
				versions.set(path, version);
				if (version && !looksBinary(version.content) && LEFTOVER_MARKER.test(version.content.toString("utf8"))) {
					unresolved.push({ path, kind: "text" });
				}
			}
			if (unresolved.length > 0) return { status: "conflicted", conflicts: unresolved };
			if (files.length === 0) return { status: "landed", files: [], landingId: null };

			const coordinator = await backend.freezeCoordinator();
			try {
				const touched = new Set(await backend.changed(state.base, coordinator));
				const retry = files.filter((path) => touched.has(path));
				if (retry.length > 0) return { status: "retry", files: retry };
			} finally {
				await backend.release(coordinator);
			}

			const landingId = randomUUID();
			const recordDir = join(this.storage(state.id), "landings", landingId);
			const record: LandingFile[] = [];
			for (const path of files) {
				const before = await backend.read(state.base, path);
				if (before) await writeVersion(recordDir, path, before);
				const after = versions.get(path) ?? null;
				record.push({
					path,
					existed: before !== null,
					executable: before?.executable ?? false,
					after: contentId(after),
				});
			}
			await this.saveLanding(state.id, { id: landingId, at: Date.now(), files: record, status: "landed" });
			for (const path of files) await writeVersion(state.coordinatorDir, path, versions.get(path) ?? null);
			await this.save({ ...state, base: await backend.adoptBase(copy) });
			adopted = true;
			return { status: "landed", files, landingId };
		} finally {
			if (!adopted) await backend.release(copy);
		}
	}

	private async undoNow(id: string, landingId: string, force: boolean): Promise<UndoResult> {
		const state = await this.load(id);
		const landing = await this.loadLanding(id, landingId);
		if (!state || landing?.status !== "landed" || landing.files.length === 0) return { status: "unavailable" };
		const changed: string[] = [];
		for (const file of landing.files) {
			const current = await readIfExists(join(state.coordinatorDir, file.path));
			if (contentIdOf(current) !== file.after) changed.push(file.path);
		}
		if (changed.length > 0 && !force) return { status: "changed", files: changed };
		const recordDir = join(this.storage(id), "landings", landingId);
		const befores = await Promise.all(
			landing.files.map(async (file): Promise<FileVersion | null> => {
				if (!file.existed) return null;
				return { content: await readFile(join(recordDir, file.path)), executable: file.executable };
			}),
		);
		for (const [index, file] of landing.files.entries()) {
			await writeVersion(state.coordinatorDir, file.path, befores[index] ?? null);
		}
		// The copy keeps its changes: where its base still says "landed", it goes back to "before".
		const backend = await this.backend(state);
		const patches: Array<{ path: string; version: FileVersion | null }> = [];
		for (const [index, file] of landing.files.entries()) {
			if (contentId(await backend.read(state.base, file.path)) === file.after) {
				patches.push({ path: file.path, version: befores[index] ?? null });
			}
		}
		if (patches.length > 0) await this.save({ ...state, base: await backend.patchBase(patches) });
		await this.saveLanding(id, { ...landing, status: "undone" });
		return { status: "undone", files: landing.files.map((file) => file.path) };
	}

	/** Three-way merge of text; null when any side is binary or absent. */
	private async mergeText(
		state: CopyState,
		base: FileVersion | null,
		copy: FileVersion | null,
		coordinator: FileVersion | null,
	): Promise<{ version: FileVersion; conflicted: boolean } | null> {
		if (!copy || !coordinator) return null;
		if ([base, copy, coordinator].some((version) => version && looksBinary(version.content))) return null;
		const temp = await mkdtemp(join(this.storage(state.id), "merge-"));
		try {
			const files = { copy: join(temp, "copy"), base: join(temp, "base"), coordinator: join(temp, "coordinator") };
			await writeFile(files.copy, copy.content);
			await writeFile(files.base, base?.content ?? Buffer.alloc(0));
			await writeFile(files.coordinator, coordinator.content);
			const git = await this.git();
			const merged = await git.raw(temp, [
				"merge-file",
				"-p",
				"-L",
				COPY_LABEL,
				"-L",
				"base",
				"-L",
				COORDINATOR_LABEL,
				files.copy,
				files.base,
				files.coordinator,
			]);
			// The exit status counts conflicts; 128 and up is a failure.
			if (merged.code < 0 || merged.code >= 128) return null;
			// Both sides changed the mode: the coordinator's wins, as for content outside the conflicts.
			const executable = copy.executable === base?.executable ? coordinator.executable : copy.executable;
			return { version: { content: merged.stdout, executable }, conflicted: merged.code > 0 };
		} finally {
			await rm(temp, { recursive: true, force: true });
		}
	}

	private async git(): Promise<Git> {
		const executable = await this.options.resolveGit();
		if (!executable) throw new Error("No git executable is available");
		return new Git(executable);
	}

	private async backend(state: CopyState): Promise<CopyBackend> {
		const storage = this.storage(state.id);
		return state.kind === "git-worktree"
			? gitBackend(await this.git(), state, storage)
			: cloneBackend(state, storage);
	}

	private storage(id: string): string {
		if (!SAFE_ID.test(id)) throw new Error(`Invalid working copy id: ${id}`);
		return join(this.options.root, id);
	}

	private async openState(id: string): Promise<CopyState> {
		const state = await this.load(id);
		if (!state) throw new Error(`No working copy ${id}`);
		if (state.status !== "open") throw new Error(`Working copy ${id} was discarded`);
		return state;
	}

	private async load(id: string): Promise<CopyState | undefined> {
		const raw = await readIfExists(this.stateFile(id));
		return raw ? (JSON.parse(raw.toString("utf8")) as CopyState) : undefined;
	}

	private async save(state: CopyState): Promise<void> {
		await writeJson(this.stateFile(state.id), state);
	}

	private async loadLanding(id: string, landingId: string): Promise<LandingRecord | undefined> {
		if (!SAFE_ID.test(landingId)) return undefined;
		const raw = await readIfExists(join(this.storage(id), "landings", `${landingId}.json`));
		return raw ? (JSON.parse(raw.toString("utf8")) as LandingRecord) : undefined;
	}

	private async saveLanding(id: string, record: LandingRecord): Promise<void> {
		await writeJson(join(this.storage(id), "landings", `${record.id}.json`), record);
	}
}

function toWorkingCopy(state: CopyState): WorkingCopy {
	const { id, kind, coordinatorDir, path, cwd, status } = state;
	return { id, kind, coordinatorDir, path, cwd, status };
}

function isInside(parent: string, child: string): boolean {
	const path = relative(parent, child);
	return path === "" || (!path.startsWith("..") && !isAbsolute(path));
}

function contentId(version: FileVersion | null): string | null {
	return contentIdOf(version?.content ?? null);
}

function contentIdOf(content: Buffer | null): string | null {
	return content ? createHash("sha1").update(content).digest("hex") : null;
}

async function readIfExists(path: string): Promise<Buffer | null> {
	try {
		return await readFile(path);
	} catch {
		return null;
	}
}

async function writeJson(path: string, value: unknown): Promise<void> {
	await mkdir(join(path, ".."), { recursive: true });
	const temp = `${path}.${randomUUID()}.tmp`;
	await writeFile(temp, `${JSON.stringify(value, null, "\t")}\n`);
	await rename(temp, path);
}
