import { execFile, spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, realpathSync } from "node:fs";
import {
	chmod,
	copyFile,
	cp,
	mkdir,
	mkdtemp,
	readdir,
	readFile,
	realpath,
	rename,
	rm,
	stat,
	utimes,
	writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, dirname, join, resolve } from "node:path";
import { getAppLogger } from "../logger.js";
import { WORKTREE_TRASH_MARK } from "../storage/storage-rules.js";
import {
	branchDirName,
	decideApply,
	isInside,
	looksBinary,
	type PendingFile,
	type PullRequestSummary,
	parseRawDiff,
	parseSetupConfig,
	parseWorktreeList,
	pendingResolved,
	pickGitHubRemote,
	pullRequestBranch,
	pullRequestFromApi,
	pullRequestFromGh,
	repoDirName,
	sessionCwdInWorktree,
	setupConfigHash,
	suggestBranchName,
	uniqueBranchName,
	VETTA_BRANCH_PREFIX,
	type WorktreeEntry,
} from "./worktree-model.js";
import {
	appliedRecordOf,
	approvedSetupHash,
	approveSetup,
	autoNamedWorktreeOf,
	awaitingMerges,
	type CreatedWorktree,
	createdWorktree,
	createdWorktrees,
	forgetWorktree,
	projectCwdForWorktreeSession,
	projectOfWorktree,
	rememberApplied,
	rememberCreatedWorktree,
	rememberWorktreeSession,
	settleMerge,
	updateCreatedWorktree,
	worktreesRoot,
} from "./worktree-state.js";

/**
 * Git worktree sessions (ADR-0172): list a project's worktrees, create one
 * under `~/.vetta/worktrees/`, bind a session to it, set it up, carry its
 * changes back into the project directory, and remove it again.
 */

const GIT_TIMEOUT_MS = 60_000;
const SETUP_TIMEOUT_MS = 15 * 60_000;
const OUTPUT_TAIL_CHARS = 20_000;
const SETUP_FILE = join(".vetta", "worktrees.json");

type WorktreesChangedListener = () => void;
const changeListeners = new Set<WorktreesChangedListener>();

/** A worktree was created, removed or had its branch renamed; open views list them again. */
export function onWorktreesChanged(listener: WorktreesChangedListener): () => void {
	changeListeners.add(listener);
	return () => {
		changeListeners.delete(listener);
	};
}

function notifyChanged(): void {
	for (const listener of changeListeners) {
		try {
			listener();
		} catch {
			// A view failing to refresh must not fail the git operation that already happened.
		}
	}
}

interface GitResult<T extends string | Buffer = string> {
	code: number;
	stdout: T;
	stderr: string;
}

function git(cwd: string, args: readonly string[], env?: NodeJS.ProcessEnv): Promise<GitResult>;
function git(
	cwd: string,
	args: readonly string[],
	env: NodeJS.ProcessEnv | undefined,
	raw: true,
): Promise<GitResult<Buffer>>;
function git(
	cwd: string,
	args: readonly string[],
	env?: NodeJS.ProcessEnv,
	raw?: true,
): Promise<GitResult<string | Buffer>> {
	return new Promise((done) => {
		execFile(
			"git",
			[...args],
			{
				cwd,
				env: { ...process.env, ...env, GIT_TERMINAL_PROMPT: "0" },
				encoding: raw ? "buffer" : "utf8",
				maxBuffer: 512 * 1024 * 1024,
				timeout: GIT_TIMEOUT_MS,
				windowsHide: true,
			},
			(error, stdout, stderr) => {
				const failure = error as (NodeJS.ErrnoException & { code?: number | string }) | null;
				done({
					code: failure ? (typeof failure.code === "number" ? failure.code : 1) : 0,
					stdout: stdout as string | Buffer,
					stderr: String(stderr ?? ""),
				});
			},
		);
	});
}

/** Git reports real paths; `~/.vetta` or a temp directory may sit behind a symlink. */
function real(path: string): string {
	try {
		return realpathSync(path);
	} catch {
		return resolve(path);
	}
}

function managedRoot(): string {
	return real(worktreesRoot());
}

async function gitOk(cwd: string, args: readonly string[], env?: NodeJS.ProcessEnv): Promise<string> {
	const result = await git(cwd, args, env);
	if (result.code !== 0) throw new Error(result.stderr.trim() || `git ${args[0]} failed`);
	return result.stdout;
}

/** A worktree other than the project directory that a session can run in. */
export interface WorktreeOption {
	path: string;
	branch: string | null;
	/** Created by Vetta under `~/.vetta/worktrees/`; only those are removed with their session. */
	managed: boolean;
	/** Where a session of this project runs in it. */
	sessionCwd: string;
}

export interface ProjectWorktrees {
	/** The checkout the project directory is in. */
	toplevel: string;
	/** Branch the project directory has checked out; null when detached. */
	currentBranch: string | null;
	/** Local branches, most recently committed first. */
	branches: string[];
	worktrees: WorktreeOption[];
	suggestedBranch: string;
}

interface Checkout {
	realProject: string;
	toplevel: string;
	/** The repository's main worktree: the first `git worktree list` entry. */
	main: string;
	entries: WorktreeEntry[];
}

async function locate(projectCwd: string): Promise<Checkout | null> {
	let realProject: string;
	try {
		realProject = await realpath(projectCwd);
	} catch {
		return null;
	}
	const top = await git(realProject, ["rev-parse", "--show-toplevel"]);
	if (top.code !== 0) return null;
	const toplevel = resolve(top.stdout.trim());
	await git(toplevel, ["worktree", "prune"]);
	const list = await git(toplevel, ["worktree", "list", "--porcelain"]);
	if (list.code !== 0) return null;
	const entries = parseWorktreeList(list.stdout)
		.filter((entry) => !entry.bare && !entry.prunable)
		.map((entry) => ({ ...entry, path: real(entry.path) }));
	const main = entries[0]?.path;
	if (!main) return null;
	return { realProject, toplevel: real(toplevel), main, entries };
}

function optionsOf(checkout: Checkout): WorktreeOption[] {
	const root = managedRoot();
	return checkout.entries
		.filter((entry) => entry.path !== checkout.toplevel)
		.map((entry) => ({
			path: entry.path,
			branch: entry.branch,
			managed: isInside(root, entry.path),
			sessionCwd: sessionCwdInWorktree(checkout.toplevel, checkout.realProject, entry.path),
		}));
}

/** The project's worktrees and branches; null when it is not in a Git repository (or git is missing). */
export async function describeProjectWorktrees(projectCwd: string): Promise<ProjectWorktrees | null> {
	const checkout = await locate(projectCwd);
	if (!checkout) return null;
	await forgetRemovedElsewhere(checkout);
	const head = await git(checkout.toplevel, ["symbolic-ref", "--quiet", "--short", "HEAD"]);
	const refs = await git(checkout.toplevel, [
		"for-each-ref",
		"--sort=-committerdate",
		"--count=200",
		"--format=%(refname:short)",
		"refs/heads",
	]);
	return {
		toplevel: checkout.toplevel,
		currentBranch: head.code === 0 ? head.stdout.trim() || null : null,
		branches: refs.code === 0 ? refs.stdout.split("\n").filter(Boolean) : [],
		worktrees: optionsOf(checkout),
		suggestedBranch: suggestBranchName(),
	};
}

export interface CreatedWorktreeResult {
	worktreePath: string;
	sessionCwd: string;
	branch: string;
}

function uniqueDir(base: string): string {
	if (!existsSync(base)) return base;
	for (let n = 2; ; n++) {
		const candidate = `${base}-${n}`;
		if (!existsSync(candidate)) return candidate;
	}
}

/**
 * Create a worktree for `projectCwd` on `branch`. An existing local branch is
 * checked out; otherwise the branch is created from `startPoint`. Without a
 * branch it goes on a placeholder `vetta/<id>` that the session's first message
 * renames (`nameWorktreeBranchFromPrompt`).
 */
export async function createProjectWorktree(input: {
	projectCwd: string;
	branch?: string;
	startPoint?: string;
}): Promise<CreatedWorktreeResult> {
	const checkout = await locate(input.projectCwd);
	if (!checkout) throw new Error("Not a Git repository");
	const autoName = !input.branch?.trim();
	const branch = input.branch?.trim() || suggestBranchName();
	if ((await git(checkout.main, ["check-ref-format", "--branch", branch])).code !== 0) {
		throw new Error(`Invalid branch name: ${branch}`);
	}
	const exists = await branchExists(checkout.main, branch);
	const target = await addWorktree(
		checkout,
		branch,
		exists
			? ["worktree", "add", "{path}", branch]
			: ["worktree", "add", "-b", branch, "{path}", input.startPoint?.trim() || "HEAD"],
	);
	rememberCreatedWorktree(target.worktreePath, {
		repo: checkout.main,
		branch,
		startCommit: target.startCommit,
		createdBranch: !exists,
		...(autoName ? { autoName: true } : {}),
	});
	notifyChanged();
	return { worktreePath: target.worktreePath, sessionCwd: target.sessionCwd, branch };
}

async function branchExists(repo: string, branch: string): Promise<boolean> {
	return (await git(repo, ["show-ref", "--verify", "--quiet", `refs/heads/${branch}`])).code === 0;
}

/** Run `git worktree add` with `{path}` standing for a fresh directory under `~/.vetta/worktrees/`. */
async function addWorktree(
	checkout: Checkout,
	branch: string,
	args: readonly string[],
): Promise<{ worktreePath: string; sessionCwd: string; startCommit: string }> {
	const target = uniqueDir(join(managedRoot(), repoDirName(checkout.main), branchDirName(branch)));
	await mkdir(dirname(target), { recursive: true });
	await gitOk(
		checkout.main,
		args.map((arg) => (arg === "{path}" ? target : arg)),
	);
	const path = real(target);
	return {
		worktreePath: path,
		sessionCwd: sessionCwdInWorktree(checkout.toplevel, checkout.realProject, path),
		startCommit: (await gitOk(path, ["rev-parse", "HEAD"])).trim(),
	};
}

/**
 * Rename the placeholder branch of the worktree `sessionCwd` runs in, using a
 * name `generate` derives from the first message. Runs at most once per
 * worktree: the mark is cleared before asking, so a failed or empty answer
 * leaves the placeholder for good. Returns the new branch, or null.
 */
export async function nameWorktreeBranchFromPrompt(
	sessionCwd: string,
	generate: () => Promise<string | null>,
): Promise<string | null> {
	const worktreePath = autoNamedWorktreeOf(sessionCwd);
	const created = worktreePath ? createdWorktree(worktreePath) : undefined;
	if (!worktreePath || !created) return null;
	updateCreatedWorktree(worktreePath, { autoName: false });
	const slug = await generate().catch(() => null);
	if (!slug) return null;
	const entries = parseWorktreeList(await gitOk(created.repo, ["worktree", "list", "--porcelain"]));
	// The user may have switched or renamed it by hand in the meantime; then their choice stands.
	if (entries.find((entry) => real(entry.path) === worktreePath)?.branch !== created.branch) return null;
	const taken = new Set(
		(await gitOk(created.repo, ["for-each-ref", "--format=%(refname:short)", "refs/heads"])).split("\n"),
	);
	const next = uniqueBranchName(slug, taken);
	if ((await git(created.repo, ["branch", "-m", created.branch, next])).code !== 0) return null;
	updateCreatedWorktree(worktreePath, { branch: next });
	notifyChanged();
	return next;
}

/**
 * Where a new session of `projectCwd` runs when bound to `worktreePath`. Only a
 * worktree of the project's own repository is accepted: the renderer must not
 * be able to point a session (and its file access) anywhere it likes.
 */
export async function resolveWorktreeSessionCwd(projectCwd: string, worktreePath: string): Promise<string> {
	const checkout = await locate(projectCwd);
	const option = checkout ? optionsOf(checkout).find((item) => item.path === real(worktreePath)) : undefined;
	if (!option) throw new Error(`Not a worktree of this project: ${worktreePath}`);
	rememberWorktreeSession(option.sessionCwd, projectCwd);
	return option.sessionCwd;
}

/** A session's worktree, as its badge and the delete dialog show it. */
export interface SessionWorktree {
	worktreePath: string;
	branch: string | null;
	managed: boolean;
	/** Has changes not committed. */
	dirty: boolean;
	/** Commits at its HEAD the project directory's HEAD does not have; null when unknown. */
	aheadCommits: number | null;
	/** The Vetta project the session is listed under; the repository's main checkout when not known. */
	projectCwd: string;
	applied: WorktreeApplied | null;
}

/** The last time a worktree was applied to the project directory. */
export interface WorktreeApplied {
	at: number;
	/** Nothing in the worktree changed since: everything it holds is in the project directory. */
	current: boolean;
	/** Files that apply left to merge by hand or by an agent. */
	unresolved: number;
}

async function unresolvedCount(pending: readonly PendingFile[]): Promise<number> {
	const resolved = await Promise.all(
		pending.map(async (file) => pendingResolved(file, await readIfExists(file.path), contentId)),
	);
	return resolved.filter((done) => !done).length;
}

/** A worktree whose apply left files to merge, now that every one of them was dealt with. */
export interface SettledMerge {
	worktreePath: string;
	/** The Vetta project its sessions are listed under; the repository's main checkout when none. */
	projectCwd: string;
	/** How many files were left to merge. */
	files: number;
}

/**
 * A worktree whose pending files were all dealt with, by an agent or by hand; null
 * when none. Each is reported once, and one at a time: the window tells the user
 * about one, and asks for the next once that is closed.
 */
export async function takeSettledMerge(): Promise<SettledMerge | null> {
	for (const [worktreePath, applied] of awaitingMerges()) {
		if (!existsSync(worktreePath)) {
			settleMerge(worktreePath);
			continue;
		}
		if ((await unresolvedCount(applied.pending)) > 0) continue;
		settleMerge(worktreePath);
		return {
			worktreePath,
			projectCwd: projectOfWorktree(worktreePath) ?? applied.projectRoot,
			files: applied.pending.length,
		};
	}
	return null;
}

/** Null when the worktree was never applied. */
async function appliedStateOf(worktree: string): Promise<WorktreeApplied | null> {
	const applied = appliedRecordOf(worktree);
	if (!applied) return null;
	const temp = await mkdtemp(join(tmpdir(), "vetta-worktree-state-"));
	try {
		const tree = await snapshotTree(worktree, temp).catch(() => null);
		return { at: applied.at, current: tree === applied.tree, unresolved: await unresolvedCount(applied.pending) };
	} finally {
		await rm(temp, { recursive: true, force: true });
	}
}

/**
 * Delete the branch Vetta made for a worktree that is gone, when nothing on it would
 * be lost: a `vetta/` branch or a pull request's branch (the remote still has it) with
 * no commits since its start; or a `vetta/` branch never pushed whose worktree was
 * applied to the project directory in full, so its commits' content is there.
 * Branches the user made or that existed before are never touched.
 */
async function dropVettaBranch(main: string, created: CreatedWorktree, fullyApplied: boolean): Promise<boolean> {
	const ours = created.branch.startsWith(VETTA_BRANCH_PREFIX);
	if (!created.createdBranch || (!ours && created.pullRequest === undefined)) return false;
	const ref = `refs/heads/${created.branch}`;
	const ahead = await git(main, ["rev-list", "--count", `${created.startCommit}..${ref}`]);
	if (ahead.code !== 0) return false;
	const empty = ahead.stdout.trim() === "0";
	if (!empty) {
		if (!fullyApplied || !ours || created.pullRequest !== undefined) return false;
		const upstream = await git(main, ["rev-parse", "--abbrev-ref", `${created.branch}@{upstream}`]);
		if (upstream.code === 0) return false;
	}
	return (await git(main, ["branch", "-D", created.branch])).code === 0;
}

/**
 * Worktrees Vetta created that were removed some other way (a file manager, `git
 * worktree remove`): clean up their branch the same way and forget them. Run while
 * listing, so leftovers do not pile up in the branch list.
 */
async function forgetRemovedElsewhere(checkout: Checkout): Promise<void> {
	let changed = false;
	for (const [path, created] of createdWorktrees()) {
		if (real(created.repo) !== checkout.main) continue;
		if (existsSync(path) || checkout.entries.some((entry) => entry.path === real(path))) continue;
		await dropVettaBranch(checkout.main, created, false);
		forgetWorktree(path);
		changed = true;
	}
	if (changed) notifyChanged();
}

/** The worktree a session runs in; null when it runs in a repository's main checkout or outside Git. */
export async function describeSessionWorktree(sessionCwd: string): Promise<SessionWorktree | null> {
	const checkout = await locate(sessionCwd);
	if (!checkout || checkout.toplevel === checkout.main) return null;
	const entry = checkout.entries.find((item) => item.path === checkout.toplevel);
	const status = await git(checkout.toplevel, ["status", "--porcelain"]);
	const projectCwd = projectCwdForWorktreeSession(sessionCwd) ?? checkout.main;
	return {
		worktreePath: checkout.toplevel,
		branch: entry?.branch ?? null,
		managed: isInside(managedRoot(), checkout.toplevel),
		dirty: status.code !== 0 || status.stdout.trim() !== "",
		aheadCommits: await aheadOfProject(projectCwd, checkout.toplevel, entry?.head),
		projectCwd,
		applied: await appliedStateOf(checkout.toplevel),
	};
}

/**
 * Remove a linked worktree, Vetta's or one made elsewhere; never a repository's main
 * checkout, nor the worktree a project directory sits in (`projectCwd`). Its branch
 * goes too only when Vetta made it and nothing would be lost (`dropVettaBranch`);
 * the branch of a worktree made elsewhere always stays.
 */
export async function removeWorktree(
	worktreePath: string,
	force: boolean,
	projectCwd?: string,
): Promise<{ branchDeleted: boolean }> {
	const path = real(worktreePath);
	const checkout = await locate(path);
	if (!checkout || checkout.toplevel !== path || checkout.toplevel === checkout.main) {
		throw new Error(`Not a linked worktree: ${path}`);
	}
	if (projectCwd && isInside(path, real(projectCwd))) {
		throw new Error(`The project directory is inside this worktree: ${path}`);
	}
	// Asked before the worktree goes: the check snapshots it.
	const applied = await appliedStateOf(path);
	if (force) await discardWorktree(checkout.main, path);
	else await gitOk(checkout.main, ["worktree", "remove", path]);
	const created = createdWorktree(path);
	const branchDeleted = created
		? await dropVettaBranch(checkout.main, created, applied?.current === true && applied.unresolved === 0)
		: false;
	forgetWorktree(path);
	notifyChanged();
	return { branchDeleted };
}

const log = getAppLogger("worktrees");

/**
 * Throw a worktree away without waiting for its files: renaming it aside is instant
 * on the same filesystem (a sibling always is), then Git forgets it and the files go
 * in the background. `git worktree remove --force` deletes them first, which takes
 * seconds once dependencies are installed. Leftovers of a deletion the app quit
 * during are swept the next time a worktree in the same directory is removed.
 */
async function discardWorktree(main: string, path: string): Promise<void> {
	const parent = dirname(path);
	void sweepTrash(parent);
	const trash = join(parent, `.${basename(path)}${WORKTREE_TRASH_MARK}${Date.now().toString(36)}`);
	// A locked worktree survives `prune`; it is being removed on purpose.
	await git(main, ["worktree", "unlock", path]);
	try {
		await rename(path, trash);
	} catch {
		await gitOk(main, ["worktree", "remove", "--force", "--force", path]);
		return;
	}
	await gitOk(main, ["worktree", "prune"]);
	void rm(trash, { recursive: true, force: true }).catch((error: unknown) =>
		log.warn("could not delete a removed worktree's files", { trash, error }),
	);
}

async function sweepTrash(parent: string): Promise<void> {
	const names = await readdir(parent).catch(() => [] as string[]);
	await Promise.all(
		names
			.filter((name) => name.startsWith(".") && name.includes(WORKTREE_TRASH_MARK))
			.map((name) => rm(join(parent, name), { recursive: true, force: true }).catch(() => undefined)),
	);
}

/** The setup `.vetta/worktrees.json` asks for, and whether the user allowed this version to run. */
export interface WorktreeSetupPlan {
	copy: string[];
	setup: string[];
	hash: string;
	approved: boolean;
}

async function setupOf(worktreePath: string): Promise<{ main: string; plan: WorktreeSetupPlan } | null> {
	const checkout = await locate(worktreePath);
	if (!checkout) return null;
	let raw: string;
	try {
		raw = await readFile(join(checkout.main, SETUP_FILE), "utf8");
	} catch {
		return null;
	}
	const config = parseSetupConfig(raw);
	if (!config) return null;
	const hash = setupConfigHash(config);
	return { main: checkout.main, plan: { ...config, hash, approved: approvedSetupHash(checkout.main) === hash } };
}

export async function readWorktreeSetup(worktreePath: string): Promise<WorktreeSetupPlan | null> {
	return (await setupOf(worktreePath))?.plan ?? null;
}

/** Allow the commands of the setup version `hash` to run for this repository. */
export async function approveWorktreeSetup(worktreePath: string, hash: string): Promise<void> {
	const found = await setupOf(worktreePath);
	if (!found || found.plan.hash !== hash) throw new Error("The worktree setup changed; review it again");
	approveSetup(found.main, hash);
}

/** Copy the files the setup lists from the project directory; missing ones are skipped. */
export async function copyWorktreeSetupFiles(worktreePath: string): Promise<string[]> {
	const found = await setupOf(worktreePath);
	if (!found) return [];
	const copied: string[] = [];
	for (const path of found.plan.copy) {
		const from = join(found.main, path);
		if (!existsSync(from)) continue;
		await cp(from, join(worktreePath, path), { recursive: true, force: true });
		copied.push(path);
	}
	return copied;
}

export interface SetupCommandResult {
	exitCode: number;
	/** The end of what the command printed. */
	output: string;
}

/** Run setup command `index` in the worktree. Refuses a version the user has not approved. */
export async function runWorktreeSetupCommand(worktreePath: string, index: number): Promise<SetupCommandResult> {
	const found = await setupOf(worktreePath);
	const command = found?.plan.setup[index];
	if (!found || command === undefined) throw new Error("No such setup command");
	if (!found.plan.approved) throw new Error("The worktree setup has not been approved");
	return runShell(command, resolve(worktreePath));
}

function runShell(command: string, cwd: string): Promise<SetupCommandResult> {
	const [file, args] =
		process.platform === "win32"
			? [process.env.ComSpec || "cmd.exe", ["/d", "/s", "/c", command]]
			: [process.env.SHELL || "/bin/sh", ["-lc", command]];
	return new Promise((done) => {
		let output = "";
		const append = (chunk: Buffer): void => {
			output = (output + chunk.toString("utf8")).slice(-OUTPUT_TAIL_CHARS);
		};
		const child = spawn(file, args, { cwd, env: process.env, windowsHide: true, windowsVerbatimArguments: true });
		const timer = setTimeout(() => child.kill(), SETUP_TIMEOUT_MS);
		child.stdout.on("data", append);
		child.stderr.on("data", append);
		child.on("error", (error) => {
			clearTimeout(timer);
			done({ exitCode: -1, output: `${output}\n${error.message}`.trim() });
		});
		child.on("close", (code) => {
			clearTimeout(timer);
			done({ exitCode: code ?? -1, output });
		});
	});
}

export interface ApplyToProjectResult {
	/** The repository's main checkout the paths below are relative to. */
	projectRoot: string;
	/** Files now in the project directory as the worktree has them (or merged cleanly). */
	applied: string[];
	/** Text files both sides changed in the same place: written with conflict markers. */
	conflicts: string[];
	/** Files both sides changed that cannot be merged line by line (binary, or deleted on one side): left as the project directory has them. */
	unmerged: string[];
	/** Symlinks and submodules, which are not carried over. */
	skipped: string[];
}

function contentId(content: Buffer | null): string | null {
	return content ? createHash("sha1").update(content).digest("hex") : null;
}

async function readIfExists(path: string): Promise<Buffer | null> {
	try {
		return await readFile(path);
	} catch {
		return null;
	}
}

/**
 * The worktree as it is now, uncommitted and untracked files included, as a tree.
 * A copy of its index keeps git's stat cache, so this is not a full rehash.
 */
async function snapshotTree(worktree: string, temp: string): Promise<string> {
	const index = join(temp, "index");
	const realIndex = resolve(worktree, (await gitOk(worktree, ["rev-parse", "--git-path", "index"])).trim());
	if (existsSync(realIndex)) {
		await copyFile(realIndex, index);
		// Keep the index's own mtime. Git trusts cached stat data only for files older
		// than the index; a copy stamped "now" hides a same-size edit made in the same
		// second as the checkout.
		const { atime, mtime } = await stat(realIndex);
		await utimes(index, atime, mtime);
	}
	const env = { GIT_INDEX_FILE: index };
	await gitOk(worktree, ["add", "-A"], env);
	return (await gitOk(worktree, ["write-tree"], env)).trim();
}

/**
 * Carry everything the worktree changed since it forked from the project
 * directory's branch — committed or not — into the project directory, file by
 * file with a three-way merge. Only working-tree files are written: the project
 * directory's branch and index stay as they are.
 */
export async function applyWorktreeToProject(worktreePath: string): Promise<ApplyToProjectResult> {
	const checkout = await locate(worktreePath);
	if (!checkout || checkout.toplevel === checkout.main) throw new Error(`Not a worktree: ${worktreePath}`);
	const worktree = checkout.toplevel;
	const project = checkout.main;
	const base = (
		await gitOk(worktree, ["merge-base", "HEAD", (await gitOk(project, ["rev-parse", "HEAD"])).trim()])
	).trim();
	const temp = await mkdtemp(join(tmpdir(), "vetta-worktree-apply-"));
	const result: ApplyToProjectResult = { projectRoot: project, applied: [], conflicts: [], unmerged: [], skipped: [] };
	try {
		const tree = await snapshotTree(worktree, temp);
		const changes = parseRawDiff(
			await gitOk(worktree, ["diff-tree", "-r", "-z", "--raw", "--no-renames", base, tree]),
		);
		for (const change of changes) {
			if (change.mode === "120000" || change.mode === "160000") {
				result.skipped.push(change.path);
				continue;
			}
			const target = join(project, change.path);
			const baseContent = change.before
				? (await git(project, ["cat-file", "--filters", `--path=${change.path}`, change.before], undefined, true))
						.stdout
				: null;
			const ours = await readIfExists(target);
			const theirs = change.after ? await readIfExists(join(worktree, change.path)) : null;
			const decision = decideApply({
				base: contentId(baseContent),
				project: contentId(ours),
				worktree: contentId(theirs),
				binary: [baseContent, ours, theirs].some((content) => content !== null && looksBinary(content)),
			});
			if (decision === "unchanged") continue;
			if (decision === "conflict") {
				result.unmerged.push(change.path);
				continue;
			}
			if (decision === "take-worktree") {
				if (theirs === null) {
					await rm(target, { force: true });
				} else {
					await mkdir(dirname(target), { recursive: true });
					await writeFile(target, theirs);
					if (change.mode === "100755") await chmod(target, 0o755);
				}
				result.applied.push(change.path);
				continue;
			}
			const [oursFile, baseFile, theirsFile] = ["ours", "base", "theirs"].map((name) => join(temp, name));
			await writeFile(oursFile, ours ?? Buffer.alloc(0));
			await writeFile(baseFile, baseContent ?? Buffer.alloc(0));
			await writeFile(theirsFile, theirs ?? Buffer.alloc(0));
			const merged = await git(
				project,
				["merge-file", "-p", "-L", "project", "-L", "fork point", "-L", "worktree", oursFile, baseFile, theirsFile],
				undefined,
				true,
			);
			// Exit status is the number of conflicts; a negative one (255 here) is a failure.
			if (merged.code < 0 || merged.code >= 128) {
				result.unmerged.push(change.path);
				continue;
			}
			await writeFile(target, merged.stdout);
			(merged.code === 0 ? result.applied : result.conflicts).push(change.path);
		}
		const pending: PendingFile[] = [
			...result.conflicts.map((path) => ({ path: join(project, path), kind: "conflict" as const, contentId: null })),
			...(await Promise.all(
				result.unmerged.map(async (path) => ({
					path: join(project, path),
					kind: "unmerged" as const,
					contentId: contentId(await readIfExists(join(project, path))),
				})),
			)),
		];
		rememberApplied(worktree, { tree, at: Date.now(), projectRoot: project, pending, awaiting: pending.length > 0 });
	} finally {
		await rm(temp, { recursive: true, force: true });
	}
	notifyChanged();
	return result;
}

/** A worktree as the project page's management list shows it. */
export interface WorktreeDetail extends WorktreeOption {
	/** Files with uncommitted changes. */
	changedFiles: number;
	/** Commits on its branch that the project directory's branch does not have; null when unknown. */
	aheadCommits: number | null;
	applied: WorktreeApplied | null;
}

/**
 * What the storage settings make of a directory under the worktrees root:
 * `orphan` when Git no longer knows it, `finished` when removing it loses nothing
 * (clean with nothing the project directory lacks, or applied in full), otherwise
 * `unfinished`. `evidence` says why, for the user and for Vetta.
 */
export interface StorageWorktreeVerdict {
	state: "orphan" | "finished" | "unfinished";
	evidence: string[];
}

export async function judgeWorktreeForStorage(worktreePath: string): Promise<StorageWorktreeVerdict> {
	const path = real(worktreePath);
	const checkout = await locate(path);
	if (!checkout || checkout.toplevel !== path || checkout.toplevel === checkout.main) {
		return {
			state: "orphan",
			evidence: ["Git no longer knows this worktree: its repository is gone or it was unregistered"],
		};
	}
	const entry = checkout.entries.find((item) => item.path === path);
	const project = projectOfWorktree(path) ?? checkout.main;
	const evidence = [`project: ${project}`, ...(entry?.branch ? [`branch: ${entry.branch}`] : [])];
	const applied = await appliedStateOf(path);
	if (applied?.current && applied.unresolved === 0) {
		return { state: "finished", evidence: [...evidence, "everything in it was applied to the project directory"] };
	}
	const status = await git(path, ["status", "--porcelain"]);
	const changed = status.code === 0 ? status.stdout.split("\n").filter(Boolean).length : null;
	const ahead = await aheadOfProject(project, path, entry?.head);
	const open = [
		changed === null ? "its changes could not be read" : null,
		changed ? `${changed} files with uncommitted changes` : null,
		ahead === null ? "whether it has commits the project directory lacks is unknown" : null,
		ahead ? `${ahead} commits the project directory's branch does not have` : null,
		applied?.unresolved ? `${applied.unresolved} files from an apply still to merge` : null,
	].filter((fact): fact is string => fact !== null);
	return open.length === 0
		? { state: "finished", evidence: [...evidence, "clean, with nothing the project directory lacks"] }
		: { state: "unfinished", evidence: [...evidence, ...open] };
}

/** Commits at a worktree's `head` that the project directory's HEAD does not have; null when unknown. */
async function aheadOfProject(
	projectCwd: string,
	worktreePath: string,
	head: string | null | undefined,
): Promise<number | null> {
	if (!head) return null;
	const projectHead = await git(projectCwd, ["rev-parse", "HEAD"]);
	if (projectHead.code !== 0) return null;
	const ahead = await git(worktreePath, ["rev-list", "--count", `${projectHead.stdout.trim()}..${head}`]);
	return ahead.code === 0 ? Number.parseInt(ahead.stdout.trim(), 10) : null;
}

/** Every worktree of the project's repository besides the project directory, with its state. */
export async function describeWorktreeDetails(projectCwd: string): Promise<WorktreeDetail[] | null> {
	const checkout = await locate(projectCwd);
	if (!checkout) return null;
	return Promise.all(
		optionsOf(checkout).map(async (option) => {
			const status = await git(option.path, ["status", "--porcelain"]);
			const head = checkout.entries.find((entry) => entry.path === option.path)?.head;
			return {
				...option,
				changedFiles: status.code === 0 ? status.stdout.split("\n").filter(Boolean).length : 0,
				aheadCommits: await aheadOfProject(checkout.toplevel, option.path, head),
				applied: await appliedStateOf(option.path),
			};
		}),
	);
}

/** Where pull requests are read from. `gh` knows private repositories; the public API needs no login. */
export interface PullRequestSources {
	gh(args: readonly string[], cwd: string): Promise<unknown | undefined>;
	api(path: string): Promise<unknown | undefined>;
}

const GH_TIMEOUT_MS = 20_000;

const defaultSources: PullRequestSources = {
	gh: (args, cwd) =>
		new Promise((done) => {
			execFile(
				"gh",
				[...args],
				{
					cwd,
					env: { ...process.env, GH_PROMPT_DISABLED: "1", GH_NO_UPDATE_NOTIFIER: "1" },
					timeout: GH_TIMEOUT_MS,
					maxBuffer: 16 * 1024 * 1024,
					windowsHide: true,
				},
				(error, stdout) => {
					if (error) return done(undefined);
					try {
						done(JSON.parse(String(stdout)));
					} catch {
						done(undefined);
					}
				},
			);
		}),
	api: async (path) => {
		try {
			const response = await fetch(`https://api.github.com${path}`, {
				headers: {
					Accept: "application/vnd.github+json",
					"User-Agent": "Vetta",
					"X-GitHub-Api-Version": "2022-11-28",
				},
				signal: AbortSignal.timeout(GH_TIMEOUT_MS),
			});
			return response.ok ? await response.json() : undefined;
		} catch {
			return undefined;
		}
	},
};

export type PullRequestListing =
	| { status: "ok"; repo: string; pulls: PullRequestSummary[] }
	/** No remote on github.com. */
	| { status: "no-github" }
	/** Neither `gh` nor the public API answered: a private repository without `gh`, offline, or rate-limited. */
	| { status: "unavailable"; repo: string };

const PR_FIELDS = "number,title,author,headRefName,isCrossRepository,isDraft";

async function githubOf(checkout: Checkout) {
	const remotes = await git(checkout.main, ["config", "--get-regexp", "^remote\\..*\\.url$"]);
	return remotes.code === 0 ? pickGitHubRemote(remotes.stdout) : null;
}

/** The repository's open pull requests, most recently updated first. */
export async function listPullRequests(
	projectCwd: string,
	sources: PullRequestSources = defaultSources,
): Promise<PullRequestListing | null> {
	const checkout = await locate(projectCwd);
	if (!checkout) return null;
	const github = await githubOf(checkout);
	if (!github) return { status: "no-github" };
	const repo = `${github.owner}/${github.repo}`;
	const fromGh = await sources.gh(
		["pr", "list", "--repo", repo, "--state", "open", "--limit", "100", "--json", PR_FIELDS],
		checkout.main,
	);
	if (Array.isArray(fromGh)) {
		return { status: "ok", repo, pulls: fromGh.flatMap((item) => pullRequestFromGh(item) ?? []) };
	}
	const fromApi = await sources.api(`/repos/${repo}/pulls?state=open&sort=updated&direction=desc&per_page=100`);
	if (Array.isArray(fromApi)) {
		return { status: "ok", repo, pulls: fromApi.flatMap((item) => pullRequestFromApi(item, github) ?? []) };
	}
	return { status: "unavailable", repo };
}

export interface PullRequestWorktreeResult extends CreatedWorktreeResult {
	/** The pull request was already checked out in this worktree; nothing was created. */
	reused: boolean;
}

/**
 * Check pull request `number` out in a worktree. A branch of the same
 * repository is checked out under its own name, tracking the remote, so
 * pushing updates the pull request; a fork's goes on `pr/<n>`. When the
 * pull request is checked out in a worktree already, that one is returned.
 */
export async function createPullRequestWorktree(
	input: { projectCwd: string; number: number },
	sources: PullRequestSources = defaultSources,
): Promise<PullRequestWorktreeResult> {
	const checkout = await locate(input.projectCwd);
	if (!checkout) throw new Error("Not a Git repository");
	const github = await githubOf(checkout);
	if (!github) throw new Error("This repository has no GitHub remote");
	const repo = `${github.owner}/${github.repo}`;
	const fromGh = await sources.gh(
		["pr", "view", String(input.number), "--repo", repo, "--json", PR_FIELDS],
		checkout.main,
	);
	const pr =
		pullRequestFromGh(fromGh) ??
		pullRequestFromApi(await sources.api(`/repos/${repo}/pulls/${input.number}`), github);
	// Without details the pull request is still reachable as `pull/<n>/head`, like a fork's.
	const sameRepo = pr !== null && !pr.crossRepository;
	const branch = pullRequestBranch(pr ?? { number: input.number, headRef: "", crossRepository: true });
	if ((await git(checkout.main, ["check-ref-format", "--branch", branch])).code !== 0) {
		throw new Error(`Invalid branch name: ${branch}`);
	}

	const checkedOut = checkout.entries.find((entry) => entry.branch === branch);
	if (checkedOut?.path === checkout.main) {
		throw new Error(`The project directory has ${branch} checked out; switch it to another branch first`);
	}
	if (checkedOut) {
		return {
			worktreePath: checkedOut.path,
			sessionCwd: sessionCwdInWorktree(checkout.toplevel, checkout.realProject, checkedOut.path),
			branch,
			reused: true,
		};
	}

	let start: string;
	if (sameRepo) {
		const tracking = `refs/remotes/${github.remote}/${pr.headRef}`;
		await gitOk(checkout.main, ["fetch", github.remote, `+refs/heads/${pr.headRef}:${tracking}`]);
		start = tracking;
	} else {
		await gitOk(checkout.main, ["fetch", github.remote, `+refs/pull/${input.number}/head`]);
		start = (await gitOk(checkout.main, ["rev-parse", "FETCH_HEAD"])).trim();
	}
	const exists = await branchExists(checkout.main, branch);
	const target = await addWorktree(
		checkout,
		branch,
		exists
			? ["worktree", "add", "{path}", branch]
			: ["worktree", "add", ...(sameRepo ? ["--track"] : []), "-b", branch, "{path}", start],
	);
	// A local branch left from an earlier checkout catches up when it can do so without merging.
	if (exists) await git(target.worktreePath, ["merge", "--ff-only", start]);
	rememberCreatedWorktree(target.worktreePath, {
		repo: checkout.main,
		branch,
		startCommit: (await gitOk(target.worktreePath, ["rev-parse", "HEAD"])).trim(),
		createdBranch: !exists,
		pullRequest: input.number,
	});
	notifyChanged();
	return { worktreePath: target.worktreePath, sessionCwd: target.sessionCwd, branch, reused: false };
}
