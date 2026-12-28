import { execFileSync } from "node:child_process";
import {
	existsSync,
	mkdirSync,
	mkdtempSync,
	readdirSync,
	readFileSync,
	realpathSync,
	rmSync,
	utimesSync,
	writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { VETTA_HOME_ENV } from "@vetta/action-rpc";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
	applyWorktreeToProject,
	approveWorktreeSetup,
	checkoutProjectBranch,
	copyWorktreeSetupFiles,
	createProjectWorktree,
	createPullRequestWorktree,
	describeProjectWorktrees,
	describeSessionWorktree,
	describeWorktreeDetails,
	judgeWorktreeForStorage,
	listPullRequests,
	nameWorktreeBranchFromPrompt,
	type PullRequestSources,
	readWorktreeSetup,
	removeWorktree,
	resolveWorktreeSessionCwd,
	runWorktreeSetupCommand,
	takeSettledMerge,
} from "./worktree-service.js";
import { projectCwdForWorktreeSession, resetWorktreeStateCache } from "./worktree-state.js";

let scratch: string;
let repo: string;
let previousHome: string | undefined;

const git = (cwd: string, ...args: string[]): string =>
	execFileSync("git", args, { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
const write = (path: string, content: string): void => {
	mkdirSync(join(path, ".."), { recursive: true });
	writeFileSync(path, content);
};
const read = (path: string): string => readFileSync(path, "utf8");

beforeEach(() => {
	scratch = realpathSync.native(mkdtempSync(join(tmpdir(), "vetta-worktrees-")));
	previousHome = process.env[VETTA_HOME_ENV];
	process.env[VETTA_HOME_ENV] = join(scratch, "home");
	resetWorktreeStateCache();
	repo = join(scratch, "project");
	mkdirSync(repo);
	git(repo, "init", "-b", "main");
	git(repo, "config", "user.name", "Fixture");
	git(repo, "config", "user.email", "fixture@example.com");
	git(repo, "config", "commit.gpgsign", "false");
	git(repo, "config", "core.autocrlf", "false");
	git(repo, "config", "core.hooksPath", join(repo, "no-hooks"));
	write(join(repo, "app.ts"), "one\ntwo\nthree\nfour\nfive\n");
	write(join(repo, "apps", "web", "index.ts"), "web\n");
	write(join(repo, ".gitignore"), ".env\n");
	git(repo, "add", "-A");
	git(repo, "commit", "-m", "initial");
});

afterEach(() => {
	if (previousHome === undefined) delete process.env[VETTA_HOME_ENV];
	else process.env[VETTA_HOME_ENV] = previousHome;
	resetWorktreeStateCache();
	rmSync(scratch, { recursive: true, force: true });
});

describe("worktrees of a project", () => {
	it("creates a worktree in the repository's .vetta/worktrees and lists it for the project", async () => {
		expect(await describeProjectWorktrees(join(scratch, "not-a-repo"))).toBeNull();

		const created = await createProjectWorktree({ projectCwd: repo, branch: "vetta/abc123", startPoint: "main" });

		expect(created.worktreePath).toBe(join(repo, ".vetta", "worktrees", "vetta-abc123"));
		expect(read(join(created.worktreePath, "app.ts"))).toBe("one\ntwo\nthree\nfour\nfive\n");
		const info = await describeProjectWorktrees(repo);
		expect(info?.currentBranch).toBe("main");
		expect(info?.branches).toEqual(expect.arrayContaining(["main", "vetta/abc123"]));
		expect(info?.worktrees).toEqual([
			{ path: created.worktreePath, branch: "vetta/abc123", managed: true, sessionCwd: created.worktreePath },
		]);
	});

	it("keeps the repository's worktrees out of its git status without touching .gitignore", async () => {
		write(join(repo, ".git", "info", "exclude"), "# local\n*.log");
		await createProjectWorktree({ projectCwd: repo, branch: "one" });
		await createProjectWorktree({ projectCwd: repo, branch: "two" });

		expect(git(repo, "status", "--porcelain")).toBe("");
		expect(read(join(repo, ".gitignore"))).toBe(".env\n");
		expect(read(join(repo, ".git", "info", "exclude"))).toBe("# local\n*.log\n/.vetta/worktrees/\n");
	});

	it("puts a bare repository's worktrees in ~/.vetta/worktrees, not inside one of the user's worktrees", async () => {
		const bare = join(scratch, "bare.git");
		const own = join(scratch, "own");
		execFileSync("git", ["clone", "-q", "--bare", repo, bare]);
		git(bare, "worktree", "add", own, "main");

		const created = await createProjectWorktree({ projectCwd: own, branch: "feature" });

		expect(created.worktreePath.startsWith(join(scratch, "home", "worktrees"))).toBe(true);
		expect(existsSync(join(own, ".vetta"))).toBe(false);
		expect((await describeProjectWorktrees(own))?.worktrees).toEqual([
			expect.objectContaining({ path: created.worktreePath, managed: true }),
		]);
	});

	it("counts worktrees in the repository's .vetta/worktrees as Vetta's, others not", async () => {
		const nested = join(repo, ".vetta", "worktrees", "nested");
		const sibling = join(scratch, "sibling");
		git(repo, "worktree", "add", "-b", "nested", nested);
		git(repo, "worktree", "add", "-b", "sibling", sibling);

		const managed = Object.fromEntries(
			((await describeProjectWorktrees(repo))?.worktrees ?? []).map((item) => [item.path, item.managed]),
		);
		expect(managed).toEqual({ [nested]: true, [sibling]: false });
		expect((await describeSessionWorktree(nested))?.managed).toBe(true);
	});

	it("runs a session of a subdirectory project in the same subdirectory of the worktree", async () => {
		const project = join(repo, "apps", "web");
		const created = await createProjectWorktree({ projectCwd: project, branch: "feature" });

		expect(created.sessionCwd).toBe(join(created.worktreePath, "apps", "web"));
		expect(await resolveWorktreeSessionCwd(project, created.worktreePath)).toBe(created.sessionCwd);
		expect(projectCwdForWorktreeSession(created.sessionCwd)).toBe(project);
	});

	it("refuses to bind a session to a directory that is not a worktree of the project", async () => {
		const elsewhere = join(scratch, "elsewhere");
		mkdirSync(elsewhere);
		await expect(resolveWorktreeSessionCwd(repo, elsewhere)).rejects.toThrow(/Not a worktree/);
		await expect(resolveWorktreeSessionCwd(repo, repo)).rejects.toThrow(/Not a worktree/);
	});

	it("checks out an existing branch instead of creating it", async () => {
		git(repo, "branch", "existing");
		const created = await createProjectWorktree({ projectCwd: repo, branch: "existing" });
		expect(git(created.worktreePath, "rev-parse", "--abbrev-ref", "HEAD")).toBe("existing");

		await removeWorktree(created.worktreePath, false);
		// Not Vetta's branch: kept even though nothing was committed on it.
		expect(git(repo, "branch", "--list", "existing")).toContain("existing");
	});

	it("describes the worktree a session runs in, and nothing for the project directory", async () => {
		const created = await createProjectWorktree({ projectCwd: repo, branch: "vetta/dirty1" });
		expect(await describeSessionWorktree(repo)).toBeNull();
		expect(await describeSessionWorktree(created.worktreePath)).toEqual({
			worktreePath: created.worktreePath,
			branch: "vetta/dirty1",
			managed: true,
			dirty: false,
			aheadCommits: 0,
			projectCwd: repo,
			applied: null,
		});
		write(join(created.worktreePath, "app.ts"), "changed\n");
		expect((await describeSessionWorktree(created.worktreePath))?.dirty).toBe(true);
	});
});

describe("removing a worktree", () => {
	it("knows a worktree by a path in another letter case, where the file system does", async ({ skip }) => {
		const created = await createProjectWorktree({ projectCwd: repo, branch: "vetta/case" });
		const otherCase = join(repo.toUpperCase(), ".vetta", "worktrees", "vetta-case");
		if (!existsSync(otherCase)) skip();

		await removeWorktree(otherCase, true);

		expect(existsSync(created.worktreePath)).toBe(false);
	});

	it("deletes a branch Vetta made when nothing was committed on it", async () => {
		const created = await createProjectWorktree({ projectCwd: repo, branch: "vetta/empty1" });
		await resolveWorktreeSessionCwd(repo, created.worktreePath);

		expect(await removeWorktree(created.worktreePath, false)).toEqual({ branchDeleted: true, snapshot: false });
		expect(existsSync(created.worktreePath)).toBe(false);
		expect(git(repo, "branch", "--list", "vetta/empty1")).toBe("");
		// 它的会话仍归这个项目：列表里还在，打开时说明 worktree 已删除，可以一键删掉。
		expect(projectCwdForWorktreeSession(created.worktreePath)).toBe(repo);
	});

	it("keeps a branch with commits, and refuses uncommitted changes unless forced", async () => {
		const created = await createProjectWorktree({ projectCwd: repo, branch: "vetta/work1" });
		write(join(created.worktreePath, "app.ts"), "committed\n");
		git(created.worktreePath, "commit", "-am", "work");
		write(join(created.worktreePath, "app.ts"), "uncommitted\n");

		await expect(removeWorktree(created.worktreePath, false)).rejects.toThrow();
		expect(await removeWorktree(created.worktreePath, true)).toEqual({ branchDeleted: false, snapshot: false });
		expect(git(repo, "branch", "--list", "vetta/work1")).toContain("vetta/work1");
	});

	it("removes a worktree the user made elsewhere but always keeps its branch", async () => {
		const own = join(scratch, "own-worktree");
		git(repo, "worktree", "add", "-b", "mine", own);

		expect(await removeWorktree(own, true, repo)).toEqual({ branchDeleted: false, snapshot: false });
		expect(existsSync(own)).toBe(false);
		expect(git(repo, "branch", "--list", "mine")).toContain("mine");
	});

	it("lets a worktree go at once, then deletes its files and an interrupted removal's leftovers", async () => {
		const created = await createProjectWorktree({ projectCwd: repo, branch: "vetta/fast1" });
		const parent = join(created.worktreePath, "..");
		const leftover = join(parent, ".vetta-old.vetta-removing-abc");
		mkdirSync(join(leftover, "node_modules"), { recursive: true });
		git(created.worktreePath, "worktree", "lock", created.worktreePath);

		await removeWorktree(created.worktreePath, true);

		expect(existsSync(created.worktreePath)).toBe(false);
		expect(git(repo, "worktree", "list")).not.toContain(created.worktreePath);
		expect(git(repo, "branch", "--list", "vetta/fast1")).toBe("");
		await vi.waitFor(() =>
			expect(readdirSync(parent).filter((name) => name.includes(".vetta-removing-"))).toEqual([]),
		);
	});

	it("refuses the main checkout and the worktree a project directory sits in", async () => {
		const own = join(scratch, "project-worktree");
		git(repo, "worktree", "add", "-b", "project-branch", own);
		mkdirSync(join(own, "pkg"), { recursive: true });

		await expect(removeWorktree(repo, true)).rejects.toThrow(/Not a linked worktree/);
		await expect(removeWorktree(own, true, join(own, "pkg"))).rejects.toThrow(/project directory is inside/);
		expect(existsSync(own)).toBe(true);
	});

	it("counts the commits a worktree has that the project directory does not", async () => {
		const created = await createProjectWorktree({ projectCwd: repo, branch: "vetta/ahead1" });
		write(join(created.worktreePath, "app.ts"), "ahead\n");
		git(created.worktreePath, "commit", "-am", "ahead");

		expect((await describeSessionWorktree(created.worktreePath))?.aheadCommits).toBe(1);
	});
});

describe("judging a worktree for the storage settings", () => {
	it("finds the ones removing would lose nothing in, keeps the rest, and spots folders Git does not know", async () => {
		const clean = await createProjectWorktree({ projectCwd: repo, branch: "vetta/judge-clean" });
		const busy = await createProjectWorktree({ projectCwd: repo, branch: "vetta/judge-busy" });
		write(join(busy.worktreePath, "app.ts"), "committed\n");
		git(busy.worktreePath, "commit", "-am", "work");
		write(join(busy.worktreePath, "notes.md"), "draft\n");
		const applied = await createProjectWorktree({ projectCwd: repo, branch: "vetta/judge-applied" });
		write(join(applied.worktreePath, "app.ts"), "applied\n");
		await applyWorktreeToProject(applied.worktreePath);
		const stray = join(scratch, "home", "worktrees", "repo-gone", "vetta-stray");
		mkdirSync(stray, { recursive: true });

		expect((await judgeWorktreeForStorage(clean.worktreePath)).state).toBe("finished");
		expect(await judgeWorktreeForStorage(busy.worktreePath)).toEqual({
			state: "unfinished",
			evidence: [
				`project: ${repo}`,
				"branch: vetta/judge-busy",
				"1 files with uncommitted changes",
				"1 commits the project directory's branch does not have",
			],
		});
		expect(await judgeWorktreeForStorage(applied.worktreePath)).toMatchObject({
			state: "finished",
			evidence: expect.arrayContaining(["everything in it was applied to the project directory"]),
		});
		expect((await judgeWorktreeForStorage(stray)).state).toBe("orphan");
	});
});

describe("cleaning up the branch of a worktree", () => {
	it("deletes a vetta/ branch with commits once everything was applied, unless it was pushed", async () => {
		const done = await createProjectWorktree({ projectCwd: repo, branch: "vetta/applied-commit" });
		write(join(done.worktreePath, "aaa.txt"), "aaa\n");
		git(done.worktreePath, "add", "-A");
		git(done.worktreePath, "commit", "-m", "add aaa");
		await applyWorktreeToProject(done.worktreePath);
		expect((await removeWorktree(done.worktreePath, true)).branchDeleted).toBe(true);
		expect(git(repo, "branch", "--list", "vetta/applied-commit")).toBe("");

		const pushed = await createProjectWorktree({ projectCwd: repo, branch: "vetta/pushed" });
		write(join(pushed.worktreePath, "bbb.txt"), "bbb\n");
		git(pushed.worktreePath, "add", "-A");
		git(pushed.worktreePath, "commit", "-m", "add bbb");
		git(pushed.worktreePath, "branch", "--set-upstream-to=main");
		await applyWorktreeToProject(pushed.worktreePath);
		expect((await removeWorktree(pushed.worktreePath, true)).branchDeleted).toBe(false);
		expect(git(repo, "branch", "--list", "vetta/pushed")).toContain("vetta/pushed");
	});

	it("keeps a branch with commits that changed after the apply", async () => {
		const created = await createProjectWorktree({ projectCwd: repo, branch: "vetta/moved-on" });
		write(join(created.worktreePath, "ccc.txt"), "ccc\n");
		await applyWorktreeToProject(created.worktreePath);
		git(created.worktreePath, "add", "-A");
		git(created.worktreePath, "commit", "-m", "add ccc");
		write(join(created.worktreePath, "ddd.txt"), "later\n");
		git(created.worktreePath, "add", "-A");
		git(created.worktreePath, "commit", "-m", "add ddd after the apply");

		expect((await removeWorktree(created.worktreePath, true)).branchDeleted).toBe(false);
		expect(git(repo, "branch", "--list", "vetta/moved-on")).toContain("vetta/moved-on");
	});

	it("cleans up after a worktree removed outside Vetta the next time the project is listed", async () => {
		const empty = await createProjectWorktree({ projectCwd: repo, branch: "vetta/gone-empty" });
		const worked = await createProjectWorktree({ projectCwd: repo, branch: "vetta/gone-worked" });
		write(join(worked.worktreePath, "eee.txt"), "eee\n");
		git(worked.worktreePath, "add", "-A");
		git(worked.worktreePath, "commit", "-m", "add eee");
		rmSync(empty.worktreePath, { recursive: true, force: true });
		rmSync(worked.worktreePath, { recursive: true, force: true });

		const branches = (await describeProjectWorktrees(repo))?.branches ?? [];

		expect(branches).not.toContain("vetta/gone-empty");
		// Its commits exist nowhere else: kept for the user.
		expect(branches).toContain("vetta/gone-worked");
		resetWorktreeStateCache();
		const state = JSON.parse(read(join(scratch, "home", "worktrees", "state.json"))) as {
			created: Record<string, unknown>;
		};
		expect(Object.keys(state.created)).toEqual([]);
	});
});

describe("setting a new worktree up", () => {
	it("copies the listed files and runs commands only once the user approved them", async () => {
		write(join(repo, ".env"), "SECRET=1\n");
		write(
			join(repo, ".vetta", "worktrees.json"),
			JSON.stringify({ copy: [".env", "../outside", "missing.txt"], setup: ["echo ready > setup-ran.txt"] }),
		);
		const created = await createProjectWorktree({ projectCwd: repo, branch: "vetta/setup1" });

		const plan = await readWorktreeSetup(created.worktreePath);
		expect(plan).toEqual(
			expect.objectContaining({
				copy: [".env", "missing.txt"],
				setup: ["echo ready > setup-ran.txt"],
				approved: false,
			}),
		);
		expect(await copyWorktreeSetupFiles(created.worktreePath)).toEqual([".env"]);
		expect(read(join(created.worktreePath, ".env"))).toBe("SECRET=1\n");

		await expect(runWorktreeSetupCommand(created.worktreePath, 0)).rejects.toThrow(/not been approved/);
		await approveWorktreeSetup(created.worktreePath, plan!.hash);
		expect((await runWorktreeSetupCommand(created.worktreePath, 0)).exitCode).toBe(0);
		expect(read(join(created.worktreePath, "setup-ran.txt")).trim()).toBe("ready");

		// A changed setup needs approving again.
		write(join(repo, ".vetta", "worktrees.json"), JSON.stringify({ setup: ["echo other"] }));
		expect((await readWorktreeSetup(created.worktreePath))?.approved).toBe(false);
		await expect(runWorktreeSetupCommand(created.worktreePath, 0)).rejects.toThrow(/not been approved/);
	});

	it("reports a failing command with its output", async () => {
		write(join(repo, ".vetta", "worktrees.json"), JSON.stringify({ setup: ["echo broken && exit 3"] }));
		const created = await createProjectWorktree({ projectCwd: repo, branch: "vetta/setup2" });
		await approveWorktreeSetup(created.worktreePath, (await readWorktreeSetup(created.worktreePath))!.hash);

		const result = await runWorktreeSetupCommand(created.worktreePath, 0);
		expect(result.exitCode).toBe(3);
		expect(result.output).toContain("broken");
	});

	it("shares the main checkout's Turbo cache directory when turbo.json is present", async () => {
		const previousTurboCache = process.env.TURBO_CACHE_DIR;
		const previousShell = process.env.SHELL;
		delete process.env.TURBO_CACHE_DIR;
		// Isolate from the host user's login shell rc files (e.g. ~/.zprofile exporting TURBO_CACHE_DIR).
		if (process.platform !== "win32") process.env.SHELL = "/bin/sh";
		try {
			write(join(repo, "turbo.json"), JSON.stringify({ tasks: {} }));
			write(
				join(repo, ".vetta", "worktrees.json"),
				JSON.stringify({ setup: ['node -e "console.log(process.env.TURBO_CACHE_DIR ?? \\"\\")"'] }),
			);
			const created = await createProjectWorktree({ projectCwd: repo, branch: "vetta/setup-turbo" });
			await approveWorktreeSetup(created.worktreePath, (await readWorktreeSetup(created.worktreePath))!.hash);

			const shared = await runWorktreeSetupCommand(created.worktreePath, 0);
			expect(shared.exitCode).toBe(0);
			expect(shared.output.trim()).toBe(join(repo, ".turbo", "cache"));

			// An explicit user-configured TURBO_CACHE_DIR takes precedence.
			process.env.TURBO_CACHE_DIR = "/custom/turbo-cache";
			const explicit = await runWorktreeSetupCommand(created.worktreePath, 0);
			expect(explicit.exitCode).toBe(0);
			expect(explicit.output.trim()).toBe("/custom/turbo-cache");
		} finally {
			if (previousTurboCache === undefined) delete process.env.TURBO_CACHE_DIR;
			else process.env.TURBO_CACHE_DIR = previousTurboCache;
			if (previousShell === undefined) delete process.env.SHELL;
			else process.env.SHELL = previousShell;
		}
	});
});

describe("applying a worktree to the project directory", () => {
	it("carries committed, uncommitted, new and deleted files over without touching the index", async () => {
		write(join(repo, "gone.ts"), "bye\n");
		git(repo, "add", "-A");
		git(repo, "commit", "-m", "add gone");
		const created = await createProjectWorktree({ projectCwd: repo, branch: "vetta/apply1" });
		const wt = created.worktreePath;
		write(join(wt, "app.ts"), "one\ntwo\nthree\nfour\nFIVE\n");
		git(wt, "commit", "-am", "committed change");
		write(join(wt, "fresh.ts"), "new file\n");
		rmSync(join(wt, "gone.ts"));
		write(join(repo, "staged.ts"), "staged by the user\n");
		git(repo, "add", "staged.ts");
		const indexBefore = git(repo, "diff", "--cached", "--name-status");

		const result = await applyWorktreeToProject(wt);

		expect(result.applied.sort()).toEqual(["app.ts", "fresh.ts", "gone.ts"]);
		expect(result.conflicts).toEqual([]);
		expect(read(join(repo, "app.ts"))).toBe("one\ntwo\nthree\nfour\nFIVE\n");
		expect(read(join(repo, "fresh.ts"))).toBe("new file\n");
		expect(existsSync(join(repo, "gone.ts"))).toBe(false);
		expect(git(repo, "rev-parse", "--abbrev-ref", "HEAD")).toBe("main");
		expect(git(repo, "diff", "--cached", "--name-status")).toBe(indexBefore);
	});

	it("sees a same-size edit made in the same second as the worktree's index", async () => {
		const created = await createProjectWorktree({ projectCwd: repo, branch: "vetta/racy" });
		const wt = created.worktreePath;
		const file = join(wt, "app.ts");
		const index = git(wt, "rev-parse", "--path-format=absolute", "--git-path", "index");
		const second = new Date(Math.floor(Date.now() / 1000) * 1000 - 60_000);
		git(wt, "config", "core.trustctime", "false");
		utimesSync(file, second, second);
		git(wt, "update-index", "--refresh");
		// Same size, same mtime, and the index written that same second: only git's racy check catches it.
		writeFileSync(file, "ONE\ntwo\nthree\nfour\nfive\n");
		utimesSync(file, second, second);
		utimesSync(index, second, second);

		const result = await applyWorktreeToProject(wt);

		expect(result.applied).toEqual(["app.ts"]);
		expect(read(join(repo, "app.ts"))).toBe("ONE\ntwo\nthree\nfour\nfive\n");
	});

	it("merges a file both sides changed in different places, and marks a clash", async () => {
		const created = await createProjectWorktree({ projectCwd: repo, branch: "vetta/apply2" });
		const wt = created.worktreePath;
		write(join(wt, "app.ts"), "one\ntwo\nthree\nfour\nFIVE\n");
		write(join(wt, "apps", "web", "index.ts"), "web from worktree\n");
		// Meanwhile the user edits the project directory.
		write(join(repo, "app.ts"), "ONE\ntwo\nthree\nfour\nfive\n");
		write(join(repo, "apps", "web", "index.ts"), "web from project\n");

		const result = await applyWorktreeToProject(wt);

		expect(result.applied).toEqual(["app.ts"]);
		expect(read(join(repo, "app.ts"))).toBe("ONE\ntwo\nthree\nfour\nFIVE\n");
		expect(result.conflicts).toEqual(["apps/web/index.ts"]);
		expect(result.unmerged).toEqual([]);
		expect(result.projectRoot).toBe(repo);
		const clash = read(join(repo, "apps", "web", "index.ts"));
		expect(clash).toContain("<<<<<<< project");
		expect(clash).toContain("web from project");
		expect(clash).toContain("web from worktree");
	});

	describe("with core.autocrlf, where a checkout writes CRLF but the project's files were saved with LF", () => {
		let wt: string;
		beforeEach(async () => {
			git(repo, "config", "core.autocrlf", "true");
			wt = (await createProjectWorktree({ projectCwd: repo, branch: "vetta/crlf" })).worktreePath;
			expect(read(join(wt, "app.ts"))).toBe("one\r\ntwo\r\nthree\r\nfour\r\nfive\r\n");
		});

		it("carries edits and deletions over instead of taking the project's files as edited", async () => {
			write(join(wt, "app.ts"), "one\ntwo\nthree\nfour\nFIVE\n");
			rmSync(join(wt, "apps", "web", "index.ts"));

			const result = await applyWorktreeToProject(wt);

			expect(result).toMatchObject({ applied: ["app.ts", "apps/web/index.ts"], conflicts: [], unmerged: [] });
			expect(read(join(repo, "app.ts"))).toBe("one\ntwo\nthree\nfour\nFIVE\n");
			expect(existsSync(join(repo, "apps", "web", "index.ts"))).toBe(false);
		});

		it("merges edits in different places and keeps the project file's line endings", async () => {
			write(join(wt, "app.ts"), "one\r\ntwo\r\nthree\r\nfour\r\nFIVE\r\n");
			write(join(repo, "app.ts"), "ONE\ntwo\nthree\nfour\nfive\n");

			const result = await applyWorktreeToProject(wt);

			expect(result).toMatchObject({ applied: ["app.ts"], conflicts: [], unmerged: [] });
			expect(read(join(repo, "app.ts"))).toBe("ONE\ntwo\nthree\nfour\nFIVE\n");
		});
	});

	it("leaves a binary file both sides changed as the project has it", async () => {
		write(join(repo, "logo.bin"), "\0base");
		git(repo, "add", "-A");
		git(repo, "commit", "-m", "binary");
		const created = await createProjectWorktree({ projectCwd: repo, branch: "vetta/apply3" });
		write(join(created.worktreePath, "logo.bin"), "\0worktree");
		write(join(repo, "logo.bin"), "\0project");

		const result = await applyWorktreeToProject(created.worktreePath);

		expect(result.conflicts).toEqual([]);
		expect(result.unmerged).toEqual(["logo.bin"]);
		expect(read(join(repo, "logo.bin"))).toBe("\0project");
	});
});

describe("remembering a worktree was applied", () => {
	it("knows a worktree is all in the project directory until it changes again", async () => {
		const created = await createProjectWorktree({ projectCwd: repo, branch: "vetta/applied1" });
		const wt = created.worktreePath;
		expect((await describeSessionWorktree(created.sessionCwd))?.applied).toBeNull();
		write(join(wt, "app.ts"), "one\ntwo\nthree\nfour\nFIVE\n");

		await applyWorktreeToProject(wt);

		expect((await describeSessionWorktree(created.sessionCwd))?.applied).toMatchObject({
			current: true,
			unresolved: 0,
		});
		// Committing what was applied changes nothing it holds.
		git(wt, "commit", "-am", "same content");
		expect((await describeWorktreeDetails(repo))?.find((item) => item.path === wt)?.applied?.current).toBe(true);

		write(join(wt, "later.ts"), "after the apply\n");
		expect((await describeSessionWorktree(created.sessionCwd))?.applied).toMatchObject({ current: false });
	});

	it("notices once the files an apply left to merge were all dealt with, and says so only once", async () => {
		write(join(repo, "logo.bin"), "\0base");
		git(repo, "add", "-A");
		git(repo, "commit", "-m", "binary");
		const created = await createProjectWorktree({ projectCwd: repo, branch: "vetta/applied2" });
		write(join(created.worktreePath, "app.ts"), "from the worktree\n");
		write(join(repo, "app.ts"), "from the project\n");
		write(join(created.worktreePath, "logo.bin"), "\0worktree");
		write(join(repo, "logo.bin"), "\0project");

		await applyWorktreeToProject(created.worktreePath);

		expect((await describeSessionWorktree(created.sessionCwd))?.applied).toMatchObject({
			current: true,
			unresolved: 2,
		});
		expect(await takeSettledMerge()).toBeNull();

		// An agent settles the text conflict: no markers left.
		write(join(repo, "app.ts"), "from both\n");
		expect((await describeSessionWorktree(created.sessionCwd))?.applied?.unresolved).toBe(1);
		expect(await takeSettledMerge()).toBeNull();

		// And picks a side for the binary file.
		write(join(repo, "logo.bin"), "\0worktree");
		expect((await describeSessionWorktree(created.sessionCwd))?.applied?.unresolved).toBe(0);
		expect(await takeSettledMerge()).toEqual({ worktreePath: created.worktreePath, projectCwd: repo, files: 2 });
		expect(await takeSettledMerge()).toBeNull();
	});

	it("forgets an apply together with the worktree", async () => {
		const created = await createProjectWorktree({ projectCwd: repo, branch: "vetta/applied3" });
		write(join(created.worktreePath, "app.ts"), "from the worktree\n");
		write(join(repo, "app.ts"), "from the project\n");
		await applyWorktreeToProject(created.worktreePath);

		await removeWorktree(created.worktreePath, true);

		expect(await takeSettledMerge()).toBeNull();
		resetWorktreeStateCache();
		const state = JSON.parse(read(join(scratch, "home", "worktrees", "state.json"))) as {
			applied: Record<string, unknown>;
		};
		expect(Object.keys(state.applied)).toEqual([]);
	});
});

describe("naming a worktree branch from the first message", () => {
	it("renames the placeholder branch once, and the branch still goes with its worktree", async () => {
		const created = await createProjectWorktree({ projectCwd: repo });
		expect(created.branch).toMatch(/^vetta\/[a-z0-9]{6}$/);
		const asked: string[] = [];
		const generate = async () => {
			asked.push("asked");
			return "fix-login-timeout";
		};

		expect(await nameWorktreeBranchFromPrompt(created.sessionCwd, generate)).toBe("vetta/fix-login-timeout");
		expect((await describeSessionWorktree(created.sessionCwd))?.branch).toBe("vetta/fix-login-timeout");
		// A later first-prompt on another session in the same worktree does not rename it again.
		expect(await nameWorktreeBranchFromPrompt(created.sessionCwd, generate)).toBeNull();
		expect(asked).toEqual(["asked"]);

		await removeWorktree(created.worktreePath, false);
		expect(git(repo, "branch", "--list", "vetta/*")).toBe("");
	});

	it("picks a free name, and keeps the placeholder when no name comes back", async () => {
		git(repo, "branch", "vetta/add-dark-mode");
		const first = await createProjectWorktree({ projectCwd: repo });
		const second = await createProjectWorktree({ projectCwd: repo });

		expect(await nameWorktreeBranchFromPrompt(first.sessionCwd, async () => "add-dark-mode")).toBe(
			"vetta/add-dark-mode-2",
		);
		expect(await nameWorktreeBranchFromPrompt(second.sessionCwd, async () => null)).toBeNull();
		expect((await describeSessionWorktree(second.sessionCwd))?.branch).toBe(second.branch);
	});

	it("leaves a branch the user named alone", async () => {
		const created = await createProjectWorktree({ projectCwd: repo, branch: "feature" });
		const asked: string[] = [];

		expect(
			await nameWorktreeBranchFromPrompt(created.sessionCwd, async () => {
				asked.push("asked");
				return "something-else";
			}),
		).toBeNull();
		expect(asked).toEqual([]);
	});
});

describe("managing a project's worktrees", () => {
	it("reports uncommitted files and commits ahead of the project directory", async () => {
		const created = await createProjectWorktree({ projectCwd: repo, branch: "feature" });
		write(join(created.worktreePath, "app.ts"), "changed\n");
		write(join(created.worktreePath, "notes.md"), "new\n");
		git(created.worktreePath, "add", "notes.md");
		git(created.worktreePath, "commit", "-m", "notes");

		const details = await describeWorktreeDetails(repo);

		expect(details).toEqual([
			expect.objectContaining({ path: created.worktreePath, branch: "feature", changedFiles: 1, aheadCommits: 1 }),
		]);
	});
});

describe("pull requests", () => {
	let remote: string;
	const noGh: PullRequestSources["gh"] = async () => undefined;

	beforeEach(() => {
		remote = join(scratch, "remote.git");
		git(scratch, "init", "--bare", "-b", "main", remote);
		git(repo, "remote", "add", "origin", "https://github.com/acme/widgets.git");
		git(repo, "config", `url.${remote}.insteadOf`, "https://github.com/acme/widgets.git");
		git(repo, "push", "origin", "main");
		// A branch of the repository itself, and a fork's change that only exists as refs/pull/9/head.
		git(repo, "switch", "-c", "feature-x");
		write(join(repo, "app.ts"), "from feature-x\n");
		git(repo, "commit", "-am", "feature-x");
		git(repo, "push", "origin", "feature-x");
		git(repo, "switch", "-c", "fork-work", "main");
		write(join(repo, "app.ts"), "from a fork\n");
		git(repo, "commit", "-am", "fork");
		git(repo, "push", "origin", "fork-work:refs/pull/9/head");
		git(repo, "switch", "main");
		git(repo, "branch", "-D", "feature-x", "fork-work");
	});

	const api =
		(pulls: Record<number, unknown>): PullRequestSources["api"] =>
		async (path) => {
			if (path.startsWith("/repos/acme/widgets/pulls?")) return Object.values(pulls);
			const number = Number(/\/pulls\/(\d+)$/.exec(path)?.[1]);
			return pulls[number];
		};
	const pulls = {
		7: {
			number: 7,
			title: "Add X",
			user: { login: "dev" },
			head: { ref: "feature-x", repo: { full_name: "acme/widgets" } },
		},
		9: {
			number: 9,
			title: "Fork fix",
			user: { login: "guest" },
			head: { ref: "main", repo: { full_name: "guest/widgets" } },
		},
	};

	it("lists open pull requests through the public API when gh is unavailable", async () => {
		const listing = await listPullRequests(repo, { gh: noGh, api: api(pulls) });

		expect(listing).toEqual({
			status: "ok",
			repo: "acme/widgets",
			pulls: [
				{ number: 7, title: "Add X", author: "dev", headRef: "feature-x", crossRepository: false, draft: false },
				{ number: 9, title: "Fork fix", author: "guest", headRef: "main", crossRepository: true, draft: false },
			],
		});
		expect(await listPullRequests(repo, { gh: noGh, api: async () => undefined })).toEqual({
			status: "unavailable",
			repo: "acme/widgets",
		});
		git(repo, "remote", "remove", "origin");
		expect(await listPullRequests(repo, { gh: noGh, api: api(pulls) })).toEqual({ status: "no-github" });
	});

	it("checks a branch of the repository out under its own name, tracking the remote, once", async () => {
		const sources = { gh: noGh, api: api(pulls) };
		const created = await createPullRequestWorktree({ projectCwd: repo, number: 7 }, sources);

		expect(created).toMatchObject({ branch: "feature-x", reused: false });
		expect(read(join(created.worktreePath, "app.ts"))).toBe("from feature-x\n");
		expect(git(created.worktreePath, "rev-parse", "--abbrev-ref", "@{upstream}")).toBe("origin/feature-x");
		const again = await createPullRequestWorktree({ projectCwd: repo, number: 7 }, sources);
		expect(again).toMatchObject({ worktreePath: created.worktreePath, reused: true });

		await removeWorktree(created.worktreePath, false);
		expect(git(repo, "branch", "--list", "feature-x")).toBe("");
	});

	it("checks a fork's pull request out on pr/<n>, also without any details about it", async () => {
		const fork = await createPullRequestWorktree({ projectCwd: repo, number: 9 }, { gh: noGh, api: api(pulls) });
		expect(fork.branch).toBe("pr/9");
		expect(read(join(fork.worktreePath, "app.ts"))).toBe("from a fork\n");
		await removeWorktree(fork.worktreePath, false);

		const blind = await createPullRequestWorktree(
			{ projectCwd: repo, number: 9 },
			{ gh: noGh, api: async () => undefined },
		);
		expect(blind.branch).toBe("pr/9");
		expect(read(join(blind.worktreePath, "app.ts"))).toBe("from a fork\n");
	});
});

describe("switching branches in the project directory", () => {
	it("switches to an existing local branch and creates a new branch from a start point", async () => {
		git(repo, "branch", "feature/a");

		const switched = await checkoutProjectBranch({ projectCwd: repo, branch: "feature/a" });
		expect(switched).toEqual({ branch: "feature/a" });
		expect(git(repo, "symbolic-ref", "--short", "HEAD")).toBe("feature/a");

		const created = await checkoutProjectBranch({
			projectCwd: repo,
			branch: "feature/b",
			create: true,
			startPoint: "main",
		});
		expect(created).toEqual({ branch: "feature/b" });
		expect(git(repo, "symbolic-ref", "--short", "HEAD")).toBe("feature/b");
		expect(git(repo, "rev-parse", "feature/b")).toBe(git(repo, "rev-parse", "main"));
	});

	it("refuses a branch already checked out in another worktree or with an invalid name", async () => {
		await createProjectWorktree({ projectCwd: repo, branch: "in-worktree", startPoint: "main" });

		await expect(checkoutProjectBranch({ projectCwd: repo, branch: "in-worktree" })).rejects.toThrow(
			/already checked out in another worktree/,
		);
		await expect(checkoutProjectBranch({ projectCwd: repo, branch: "bad..name" })).rejects.toThrow(
			/Invalid branch name/,
		);
		expect(git(repo, "symbolic-ref", "--short", "HEAD")).toBe("main");
	});
});
