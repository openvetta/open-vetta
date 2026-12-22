import { existsSync } from "node:fs";
import { copyFile, mkdir, mkdtemp, rm, stat, utimes } from "node:fs/promises";
import { join, resolve } from "node:path";
import type { CopyBackend, CopyState, FileVersion } from "./backend.js";
import type { Git } from "./git.js";

/**
 * Copies of a git repository are linked worktrees on a detached HEAD (ADR-0181).
 * Frozen states are trees in the repository's object store: the working files as
 * they are, uncommitted and untracked ones included, ignored ones not. Refs under
 * `refs/vetta/swarm/<id>/` keep the base and a discarded copy from garbage collection.
 */

/** Internal commits need an identity even where the user has none configured. */
const IDENTITY = {
	GIT_AUTHOR_NAME: "Vetta",
	GIT_AUTHOR_EMAIL: "vetta@localhost",
	GIT_COMMITTER_NAME: "Vetta",
	GIT_COMMITTER_EMAIL: "vetta@localhost",
};

/** Paths are data, never patterns. */
const LITERAL = { GIT_LITERAL_PATHSPECS: "1" };

const SYMLINK = "120000";
const SUBMODULE = "160000";
const EXECUTABLE = "100755";

export interface GitRepository {
	readonly toplevel: string;
	/** null when the repository has no commit yet. */
	readonly head: string | null;
}

/** The repository `dir` is in; null when it is not in one. */
export async function findRepository(git: Git, dir: string): Promise<GitRepository | null> {
	const top = await git.run(dir, ["rev-parse", "--show-toplevel"]);
	if (top.code !== 0) return null;
	const toplevel = resolve(top.stdout.trim());
	const head = await git.run(toplevel, ["rev-parse", "--verify", "--quiet", "HEAD^{commit}"]);
	return { toplevel, head: head.code === 0 ? head.stdout.trim() : null };
}

/**
 * A worktree at `path` holding what the coordinator's checkout holds now: its HEAD
 * plus its uncommitted and untracked changes, left uncommitted in the copy too.
 */
export async function openGitCopy(
	git: Git,
	repository: GitRepository & { readonly head: string },
	input: { readonly id: string; readonly path: string; readonly cwd: string; readonly storage: string },
): Promise<CopyState> {
	const base = await snapshotTree(git, repository.toplevel, input.storage);
	await checkoutTree(git, repository.toplevel, input.path, repository.head, base);
	const state: CopyState = {
		version: 1,
		id: input.id,
		kind: "git-worktree",
		coordinatorDir: repository.toplevel,
		path: input.path,
		cwd: input.cwd,
		status: "open",
		base,
	};
	await keep(git, state, "base", base);
	return state;
}

export function gitBackend(git: Git, state: CopyState, storage: string): CopyBackend {
	const repo = state.coordinatorDir;
	return {
		freezeCoordinator: () => snapshotTree(git, repo, storage),
		freezeCopy: () => snapshotTree(git, state.path, storage),
		async changed(from, to) {
			const raw = await git.ok(repo, ["diff-tree", "-r", "-z", "--raw", "--no-renames", from, to]);
			return parseRawDiff(raw);
		},
		async read(frozen, path) {
			const entry = (await git.ok(repo, ["ls-tree", "-z", frozen, "--", path], { env: LITERAL })).split("\0")[0];
			if (!entry) return null;
			const [mode, type, blob] = entry.slice(0, entry.indexOf("\t")).split(" ");
			if (type !== "blob" || !blob || mode === SYMLINK) return null;
			const content = await git.raw(repo, ["cat-file", "--filters", `--path=${path}`, blob]);
			if (content.code !== 0) throw new Error(content.stderr.trim() || `cannot read ${path}`);
			return { content: content.stdout, executable: mode === EXECUTABLE };
		},
		async adoptBase(frozen) {
			await keep(git, state, "base", frozen);
			return frozen;
		},
		async release() {
			// Unreferenced trees cost nothing until git collects them.
		},
		async patchBase(files) {
			const temp = await mkdtemp(join(storage, "index-"));
			try {
				const env = { GIT_INDEX_FILE: join(temp, "index"), ...LITERAL };
				await git.ok(repo, ["read-tree", state.base], { env });
				for (const file of files) {
					if (file.version === null) {
						await git.ok(repo, ["update-index", "--force-remove", "--", file.path], { env });
						continue;
					}
					const blob = await hashVersion(git, repo, file.path, file.version);
					const mode = file.version.executable ? EXECUTABLE : "100644";
					await git.ok(repo, ["update-index", "--add", "--cacheinfo", `${mode},${blob},${file.path}`], { env });
				}
				const tree = (await git.ok(repo, ["write-tree"], { env })).trim();
				await keep(git, state, "base", tree);
				return tree;
			} finally {
				await rm(temp, { recursive: true, force: true });
			}
		},
		async discard() {
			const tree = await snapshotTree(git, state.path, storage);
			const head = (await git.ok(state.path, ["rev-parse", "HEAD"])).trim();
			const commit = await keep(git, state, "discarded", tree, head);
			await git.ok(repo, ["worktree", "remove", "--force", "--force", state.path]);
			return { ...state, status: "discarded", discarded: { commit, head } };
		},
		async restore() {
			if (!state.discarded) throw new Error(`Working copy ${state.id} has no snapshot`);
			await checkoutTree(git, repo, state.path, state.discarded.head, `${state.discarded.commit}^{tree}`);
			await git.run(repo, ["update-ref", "-d", refOf(state, "discarded")]);
			const { discarded: _, ...rest } = state;
			return { ...rest, status: "open" };
		},
		async remove() {
			if (existsSync(state.path)) await git.run(repo, ["worktree", "remove", "--force", "--force", state.path]);
			await git.run(repo, ["worktree", "prune"]);
			const refs = await git.run(repo, ["for-each-ref", "--format=%(refname)", `refs/vetta/swarm/${state.id}/`]);
			for (const ref of refs.stdout.split("\n").filter(Boolean)) await git.run(repo, ["update-ref", "-d", ref]);
		},
	};
}

/** A detached worktree on `head` whose files are `tree`, the difference left uncommitted. */
async function checkoutTree(git: Git, repo: string, path: string, head: string, tree: string): Promise<void> {
	await git.ok(repo, ["worktree", "add", "--detach", "--no-checkout", path, head]);
	try {
		await git.ok(path, ["read-tree", "-u", "--reset", tree]);
		await git.ok(path, ["reset", "-q"]);
	} catch (error) {
		await git.run(repo, ["worktree", "remove", "--force", "--force", path]);
		throw error;
	}
}

function refOf(state: CopyState, name: "base" | "discarded"): string {
	return `refs/vetta/swarm/${state.id}/${name}`;
}

/** Point the copy's ref at a commit of `tree`; returns the commit. */
async function keep(
	git: Git,
	state: CopyState,
	name: "base" | "discarded",
	tree: string,
	parent?: string,
): Promise<string> {
	const args = [
		"commit-tree",
		tree,
		...(parent ? ["-p", parent] : []),
		"-m",
		`Vetta working copy ${state.id} ${name}`,
	];
	const commit = (await git.ok(state.coordinatorDir, args, { env: IDENTITY })).trim();
	await git.ok(state.coordinatorDir, ["update-ref", refOf(state, name), commit]);
	return commit;
}

async function hashVersion(git: Git, repo: string, path: string, version: FileVersion): Promise<string> {
	return (await git.ok(repo, ["hash-object", "-w", `--path=${path}`, "--stdin"], { input: version.content })).trim();
}

/**
 * The checkout as it is now as a tree. A copy of its index keeps git's stat cache,
 * so this is not a full rehash.
 */
async function snapshotTree(git: Git, checkout: string, storage: string): Promise<string> {
	await mkdir(storage, { recursive: true });
	const temp = await mkdtemp(join(storage, "index-"));
	try {
		const index = join(temp, "index");
		const realIndex = resolve(checkout, (await git.ok(checkout, ["rev-parse", "--git-path", "index"])).trim());
		if (existsSync(realIndex)) {
			await copyFile(realIndex, index);
			// Keep the index's own mtime: git trusts cached stat data only for files older than the index.
			const { atime, mtime } = await stat(realIndex);
			await utimes(index, atime, mtime);
		}
		const env = { GIT_INDEX_FILE: index };
		await git.ok(checkout, ["add", "-A"], { env });
		return (await git.ok(checkout, ["write-tree"], { env })).trim();
	} finally {
		await rm(temp, { recursive: true, force: true });
	}
}

/** Changed paths from `git diff-tree -r -z --raw`, without symlinks and submodules. */
function parseRawDiff(raw: string): string[] {
	const fields = raw.split("\0");
	const paths: string[] = [];
	for (let index = 0; index + 1 < fields.length; index += 2) {
		const [before, after] = (fields[index] ?? "").replace(/^:/, "").split(" ");
		const path = fields[index + 1];
		if (!path) continue;
		if ([before, after].some((mode) => mode === SYMLINK || mode === SUBMODULE)) continue;
		paths.push(path);
	}
	return paths;
}
