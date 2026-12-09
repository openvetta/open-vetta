import type { PluginCommandRunResult } from "@vetta-org/plugin-sdk";
import { resolveRepoRoot } from "./run";
import { getGitCommand, notifyInfo, shadowRepoCache, translate } from "./runtime";

/**
 * Where a directory's turn snapshots live.
 *
 * A Git working tree keeps them in its own object store. Any other directory (an
 * SVN checkout, a plain folder) gets a shadow repository under
 * `~/.vetta/turn-snapshots/`: a bare git directory whose work tree is the project,
 * so the project itself never gains a `.git` and its own version control sees
 * nothing. Both kinds answer the same questions through {@link snapshotGit}.
 */
export type SnapshotRepo = { kind: "repo"; root: string } | { kind: "shadow"; root: string; gitDir: string };

/** Untracked files a single shadow snapshot may pick up before the directory is judged too big. */
export const SHADOW_MAX_NEW_FILES = 20_000;

/** Files at least this big are left out of shadow snapshots. */
export const SHADOW_LARGE_FILE_BYTES = 5 * 1024 * 1024;

/** Shadow repositories bigger than this stop taking snapshots. */
export const SHADOW_MAX_STORE_BYTES = 500 * 1024 * 1024;

/** Snapshots kept besides the ones a review still points at: the latest, plus a turn starting meanwhile. */
const SHADOW_KEEP_RECENT = 3;

const KEEP_REF_PREFIX = "refs/vetta/keep/";

/** Blob that stands in for a large file left out of a shadow snapshot (the empty blob). */
export const SKIPPED_BLOB = "e69de29bb2d1d6434b8b29ae775ad8c2e48c5391";

/**
 * Directories no project wants snapshotted: other version control systems'
 * bookkeeping, dependency installs and build output. A Git repository answers
 * this with its `.gitignore`; a directory without one would otherwise copy
 * `node_modules` into the snapshot store. `.gitignore` files that happen to exist
 * are still honoured on top of this list.
 */
const SHADOW_EXCLUDED_DIRS = [
	".git",
	".svn",
	".hg",
	".bzr",
	"CVS",
	"node_modules",
	"bower_components",
	".venv",
	"venv",
	"__pycache__",
	".gradle",
	".next",
	".nuxt",
	".turbo",
	".cache",
	"dist",
	"build",
	"target",
	// Unity and Unreal caches: the bulk of a game project's disk, none of it source.
	"Library",
	"Temp",
	"Intermediate",
	"DerivedDataCache",
];

const SHADOW_EXCLUDED_FILES = [".DS_Store", "Thumbs.db"];

/** Pathspec limiting a shadow `git add` to what is worth snapshotting. */
export const SHADOW_PATHSPEC = [
	".",
	...SHADOW_EXCLUDED_DIRS.map((dir) => `:(exclude,glob)**/${dir}/**`),
	...SHADOW_EXCLUDED_FILES.map((file) => `:(exclude,glob)**/${file}`),
];

interface ShadowEntry {
	gitDir: string;
	disabled: boolean;
}

/**
 * Line-ending conversion would make a put-back file differ from the original
 * (Git for Windows ships `core.autocrlf=true`), so shadow commands store and
 * restore bytes as they are.
 */
const SHADOW_CONFIG = ["-c", "core.autocrlf=false", "-c", "core.safecrlf=false"];

/** Run git against a snapshot store, from the project directory. */
export function snapshotGit(
	repo: SnapshotRepo,
	args: string[],
	options: { env?: Record<string, string>; timeoutMs?: number; stdoutEncoding?: "utf8" | "base64" } = {},
): Promise<PluginCommandRunResult> {
	// `--work-tree=.` rather than an absolute path: for a remote project `root` is an
	// `ssh://` workspace id, and only the cwd is translated to the remote machine.
	const prefix = repo.kind === "shadow" ? [...SHADOW_CONFIG, `--git-dir=${repo.gitDir}`, "--work-tree=."] : [];
	return getGitCommand().run("git", [...prefix, ...args], { cwd: repo.root, ...options });
}

export function gitFailure(res: PluginCommandRunResult, what: string): Error {
	return new Error(res.stderr.trim() || `git ${what} failed (exit ${res.exitCode})`);
}

/** Stable, filesystem-safe name for the shadow repository of `root`. */
export function shadowRepoName(root: string): string {
	// Two FNV-1a passes with different offsets: 64 bits keep unrelated projects apart.
	let a = 0x811c9dc5;
	let b = 0x01000193;
	for (let i = 0; i < root.length; i++) {
		const c = root.charCodeAt(i);
		a = Math.imul(a ^ c, 0x01000193) >>> 0;
		b = Math.imul(b ^ c, 0x811c9dc5) >>> 0;
	}
	const base = root.replace(/[\\/]+$/, "").split(/[\\/]/).pop() ?? "";
	const slug = base.replace(/[^A-Za-z0-9._-]+/g, "-").replace(/^[.-]+/, "").slice(0, 40) || "project";
	return `${slug}-${a.toString(16).padStart(8, "0")}${b.toString(16).padStart(8, "0")}.git`;
}

/** Compare paths as the filesystem would: Windows separators and drive-letter case vary. */
function comparablePath(path: string): string {
	const slashed = path.replace(/\\/g, "/").replace(/\/+$/, "");
	return /^[A-Za-z]:\//.test(slashed) ? slashed.toLowerCase() : slashed;
}

async function openShadow(root: string): Promise<ShadowEntry | null> {
	const git = getGitCommand();
	// git expands `~` in path-typed config values, on whichever machine runs the
	// project: this is the only way to name the remote home of an SSH project.
	const home = await git.run(
		"git",
		["-c", "vetta.home=~/.vetta", "config", "--type=path", "--get", "vetta.home"],
		{ cwd: root },
	);
	const vettaHome = home.stdout.trim();
	if (home.exitCode !== 0 || !vettaHome || vettaHome.startsWith("~")) return null;
	// Vetta's own directories (each plain conversation gets one under `conversation/`)
	// are not projects anyone reviews. `workspace/` is the exception: it is where
	// Vetta creates new projects by default.
	const vettaRoot = `${comparablePath(vettaHome)}/`;
	const dir = `${comparablePath(root)}/`;
	if (dir.startsWith(vettaRoot) && !dir.startsWith(`${vettaRoot}workspace/`)) return null;
	const gitDir = `${vettaHome}/turn-snapshots/${shadowRepoName(root)}`;
	// Re-running init on an existing repository leaves its contents alone. An empty
	// template skips the sample hooks git would otherwise copy into every one.
	// SHA-1 even when the user defaults to SHA-256: the large-file placeholder is the SHA-1 empty blob.
	const init = await git.run(
		"git",
		["-c", "init.defaultObjectFormat=sha1", "init", "--bare", "--quiet", "--template=", gitDir],
		{ cwd: root },
	);
	if (init.exitCode !== 0) return null;
	const flag = await git.run("git", [`--git-dir=${gitDir}`, "config", "--get", "vetta.disabled"], { cwd: root });
	return { gitDir, disabled: flag.stdout.trim() === "true" };
}

/**
 * The snapshot store for `cwd`, or null when there is none: git is missing, the
 * directory proved too big for shadow snapshots, or it is not a Git repository
 * and `allowShadow` is off (no shadow repository is created then).
 */
export async function resolveSnapshotRepo(cwd: string, { allowShadow = true } = {}): Promise<SnapshotRepo | null> {
	const root = await resolveRepoRoot(cwd);
	if (root) return { kind: "repo", root };
	if (!allowShadow) return null;
	const cache = shadowRepoCache<Promise<ShadowEntry | null>>();
	let entry = cache.get(cwd);
	if (!entry) {
		entry = openShadow(cwd).catch(() => null);
		cache.set(cwd, entry);
		// A failure (git not installed yet) is retried on the next turn, not remembered.
		void entry.then((value) => {
			if (!value) cache.delete(cwd);
		});
	}
	const shadow = await entry;
	if (!shadow || shadow.disabled) return null;
	return { kind: "shadow", root: cwd, gitDir: shadow.gitDir };
}

/**
 * Open the shadow repository afresh on the next snapshot. Settings → Storage can
 * delete it while the app runs; reopening recreates it instead of failing every turn.
 */
export function forgetShadowRepo(cwd: string): void {
	shadowRepoCache().delete(cwd);
}

/** Thrown when a shadow snapshot gives up on a directory; the store has been switched off. */
export class ShadowRepoDisabled extends Error {}

/**
 * Refuse to work on a store switched off since `repo` was resolved: a snapshot
 * would refill what switching off just freed, with nothing left to prune it.
 */
export async function assertShadowEnabled(repo: SnapshotRepo & { kind: "shadow" }): Promise<void> {
	const entry = await shadowRepoCache<Promise<ShadowEntry | null>>().get(repo.root);
	if (entry?.disabled) throw new ShadowRepoDisabled(`Turn snapshots disabled for ${repo.root}`);
}

/**
 * Stop taking shadow snapshots of a directory and free what it took. Remembered in
 * the shadow repository's own config, so it holds across restarts and machines.
 */
export async function disableShadowRepo(repo: SnapshotRepo & { kind: "shadow" }): Promise<ShadowRepoDisabled> {
	await snapshotGit(repo, ["config", "vetta.disabled", "true"]);
	const entry = await shadowRepoCache<Promise<ShadowEntry | null>>().get(repo.root);
	if (entry) entry.disabled = true;
	const refs = await snapshotGit(repo, ["for-each-ref", "--format=%(refname)", KEEP_REF_PREFIX]);
	for (const ref of refs.stdout.split("\n").filter(Boolean)) await snapshotGit(repo, ["update-ref", "-d", ref]);
	await snapshotGit(repo, ["read-tree", "--empty"]);
	await snapshotGit(repo, ["prune", "--expire=now"]);
	notifyInfo(translate("review.shadowDisabled"));
	return new ShadowRepoDisabled(`Turn snapshots disabled for ${repo.root}`);
}

/** What a shadow snapshot is about to pick up for the first time. */
export interface NewFiles {
	files: string[];
	/**
	 * Git repositories inside the directory (listed as `dir/`). `git add` fails
	 * outright on one without commits, so they stay out of the snapshot.
	 */
	nestedRepos: string[];
}

/**
 * List the files a shadow snapshot would add. A directory that would bring in
 * too many is switched off before anything is hashed; any other failure only
 * costs this snapshot.
 */
export async function listNewFiles(repo: SnapshotRepo & { kind: "shadow" }, timeoutMs: number): Promise<NewFiles> {
	let res: PluginCommandRunResult;
	try {
		res = await snapshotGit(repo, ["ls-files", "--others", "--exclude-standard", "-z", "--", ...SHADOW_PATHSPEC], { timeoutMs });
	} catch (error) {
		// The host rejects output past its cap: hundreds of thousands of new files.
		if (/output exceeded/i.test(error instanceof Error ? error.message : String(error))) throw await disableShadowRepo(repo);
		throw error;
	}
	if (res.exitCode !== 0) throw gitFailure(res, "ls-files");
	const entries = res.stdout.split("\0").filter(Boolean);
	if (entries.length > SHADOW_MAX_NEW_FILES) throw await disableShadowRepo(repo);
	return {
		files: entries.filter((entry) => !entry.endsWith("/")),
		nestedRepos: entries.filter((entry) => entry.endsWith("/")),
	};
}

/** Pathspec that keeps nested repositories out of a shadow `git add`. */
export function nestedRepoExcludes(nestedRepos: readonly string[]): string[] {
	return nestedRepos.map((dir) => `:(exclude,literal)${dir}`);
}

/**
 * Parse `ls-files --debug -z`: each path ends with NUL, followed by its indented
 * stat lines (one of them `size: N`), which run up to the next path.
 */
export function parseIndexSizes(raw: string): Map<string, number> {
	const out = new Map<string, number>();
	const chunks = raw.split("\0");
	let path = chunks[0] ?? "";
	for (let i = 1; i < chunks.length; i++) {
		const chunk = chunks[i] ?? "";
		const cut = chunk.lastIndexOf("\n");
		const stats = cut === -1 ? chunk : chunk.slice(0, cut);
		const size = /\bsize: (\d+)/.exec(stats);
		if (path && size) out.set(path, Number(size[1]));
		path = cut === -1 ? "" : chunk.slice(cut + 1);
	}
	return out;
}

/** Command-line characters per `ls-files` / `update-index` call: well inside Windows' 32K limit. */
const BATCH_CHARS = 8_000;

/** Split `paths` so each batch, with `overhead` extra characters per path, fits one command line. */
function batchPaths(paths: readonly string[], overhead = 1): string[][] {
	const batches: string[][] = [];
	let current: string[] = [];
	let chars = 0;
	for (const path of paths) {
		const cost = path.length + overhead;
		if (current.length > 0 && chars + cost > BATCH_CHARS) {
			batches.push(current);
			current = [];
			chars = 0;
		}
		current.push(path);
		chars += cost;
	}
	if (current.length > 0) batches.push(current);
	return batches;
}

/**
 * Take large files among `added` back out of the shadow index just staged. Each
 * becomes an empty placeholder marked skip-worktree, so later `git add -A` runs
 * neither hash it again nor report it changed. Returns whether anything was
 * dropped (its blob is then garbage awaiting a prune).
 */
export async function evictLargeFiles(repo: SnapshotRepo & { kind: "shadow" }, added: readonly string[]): Promise<boolean> {
	const large: string[] = [];
	for (const batch of batchPaths(added)) {
		const res = await snapshotGit(repo, ["--literal-pathspecs", "ls-files", "--debug", "-z", "--", ...batch]);
		if (res.exitCode !== 0) throw gitFailure(res, "ls-files");
		for (const [path, size] of parseIndexSizes(res.stdout)) if (size >= SHADOW_LARGE_FILE_BYTES) large.push(path);
	}
	if (large.length === 0) return false;
	const empty = await snapshotGit(repo, ["hash-object", "-w", "/dev/null"]);
	if (empty.exitCode !== 0) throw gitFailure(empty, "hash-object");
	// update-index gets each path behind `--cacheinfo 100644,<blob>,` (the --skip-worktree call is shorter).
	for (const batch of batchPaths(large, `--cacheinfo 100644,${SKIPPED_BLOB},`.length + 2)) {
		const cacheinfo = batch.flatMap((path) => ["--cacheinfo", `100644,${SKIPPED_BLOB},${path}`]);
		const put = await snapshotGit(repo, ["update-index", "--add", ...cacheinfo]);
		if (put.exitCode !== 0) throw gitFailure(put, "update-index");
		const skip = await snapshotGit(repo, ["update-index", "--skip-worktree", "--", ...batch]);
		if (skip.exitCode !== 0) throw gitFailure(skip, "update-index");
	}
	return true;
}

let keepSequence = 0;

/**
 * Pin a fresh snapshot tree with a ref. A shadow repository prunes everything
 * unreferenced right away, so a tree must be pinned before the next prune.
 * Ref names sort by creation time.
 */
export async function keepTree(repo: SnapshotRepo & { kind: "shadow" }, tree: string): Promise<void> {
	const name = `${Date.now().toString().padStart(15, "0")}-${(keepSequence++ % 10_000).toString().padStart(4, "0")}`;
	const res = await snapshotGit(repo, ["update-ref", `${KEEP_REF_PREFIX}${name}`, tree]);
	if (res.exitCode !== 0) throw gitFailure(res, "update-ref");
}

/** Bytes a repository's objects take on disk, from `count-objects -v` (which reports KiB). */
export function parseObjectStoreBytes(raw: string): number {
	let kib = 0;
	for (const line of raw.split("\n")) {
		const match = /^(size|size-pack|size-garbage): (\d+)$/.exec(line.trim());
		if (match) kib += Number(match[2]);
	}
	return kib * 1024;
}

/**
 * Drop every snapshot except the ones still in use and the most recent few, then
 * delete their objects at once. A shadow repository serves only the review of
 * the last turn, so it stays about one compressed copy of the project in size.
 * Past {@link SHADOW_MAX_STORE_BYTES} the directory is switched off.
 * Must run in the snapshot queue: a tree written but not yet pinned would go too.
 */
export async function pruneShadowRepo(repo: SnapshotRepo & { kind: "shadow" }, inUse: ReadonlySet<string>): Promise<void> {
	const refs = await snapshotGit(repo, ["for-each-ref", "--sort=refname", "--format=%(refname) %(objectname)", KEEP_REF_PREFIX]);
	if (refs.exitCode !== 0) throw gitFailure(refs, "for-each-ref");
	const entries = refs.stdout
		.split("\n")
		.filter(Boolean)
		.map((line) => line.split(" ") as [string, string]);
	const recent = new Set(entries.slice(-SHADOW_KEEP_RECENT).map(([ref]) => ref));
	for (const [ref, tree] of entries) {
		if (recent.has(ref) || inUse.has(tree)) continue;
		await snapshotGit(repo, ["update-ref", "-d", ref]);
	}
	const prune = await snapshotGit(repo, ["prune", "--expire=now"]);
	if (prune.exitCode !== 0) throw gitFailure(prune, "prune");
	const count = await snapshotGit(repo, ["count-objects", "-v"]);
	if (count.exitCode === 0 && parseObjectStoreBytes(count.stdout) > SHADOW_MAX_STORE_BYTES) {
		throw await disableShadowRepo(repo);
	}
}
