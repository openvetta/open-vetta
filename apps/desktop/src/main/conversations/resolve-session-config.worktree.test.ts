import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { VETTA_HOME_ENV } from "@vetta/action-rpc";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createProjectWorktree, removeManagedWorktree } from "../worktrees/worktree-service.js";
import { resetWorktreeStateCache } from "../worktrees/worktree-state.js";
import { resolveDesktopSessionConfig } from "./resolve-session-config.js";
import { resolveSessionListCwd } from "./session-paths.js";

vi.mock("../ipc/fs.js", () => ({
	allowProjectRoot: vi.fn(),
	readDesktopConfig: async () => ({}),
}));

let scratch: string;
let repo: string;
let previousHome: string | undefined;

const git = (cwd: string, ...args: string[]): void => {
	execFileSync("git", args, { cwd, stdio: "ignore" });
};

beforeEach(() => {
	scratch = realpathSync(mkdtempSync(join(tmpdir(), "vetta-worktree-session-")));
	previousHome = process.env[VETTA_HOME_ENV];
	process.env[VETTA_HOME_ENV] = join(scratch, "home");
	resetWorktreeStateCache();
	repo = join(scratch, "project");
	mkdirSync(repo);
	git(repo, "init", "-b", "main");
	git(repo, "config", "user.name", "Fixture");
	git(repo, "config", "user.email", "fixture@example.com");
	git(repo, "config", "commit.gpgsign", "false");
	writeFileSync(join(repo, "README.md"), "hello\n");
	git(repo, "add", "-A");
	git(repo, "commit", "-m", "initial");
});

afterEach(() => {
	if (previousHome === undefined) delete process.env[VETTA_HOME_ENV];
	else process.env[VETTA_HOME_ENV] = previousHome;
	resetWorktreeStateCache();
	rmSync(scratch, { recursive: true, force: true });
});

describe("a session that runs in a worktree", () => {
	it("runs in the worktree while it stays listed under its project", async () => {
		const created = await createProjectWorktree({ projectCwd: repo, branch: "vetta/session1" });

		const resolved = await resolveDesktopSessionConfig(
			{ cwd: repo, worktreePath: created.worktreePath },
			"other",
			"interactive",
		);

		expect(resolved.cwd).toBe(created.sessionCwd);
		expect(resolved.config.cwd).toBe(created.sessionCwd);
		expect(resolved.config).not.toHaveProperty("worktreePath");
		expect(resolveSessionListCwd(created.sessionCwd)).toBe(repo);
	});

	it("refuses a directory that is not a worktree of the project", async () => {
		const elsewhere = join(scratch, "elsewhere");
		mkdirSync(elsewhere);
		await expect(
			resolveDesktopSessionConfig({ cwd: repo, worktreePath: elsewhere }, "other", "interactive"),
		).rejects.toThrow(/Not a worktree/);
	});

	it("does not recreate a removed worktree as an empty directory when the session reopens", async () => {
		const created = await createProjectWorktree({ projectCwd: repo, branch: "vetta/session2" });
		await resolveDesktopSessionConfig({ cwd: repo, worktreePath: created.worktreePath }, "other", "interactive");
		const sessionPath = join(scratch, "session.jsonl");
		writeFileSync(sessionPath, `${JSON.stringify({ type: "session", cwd: created.sessionCwd })}\n`);
		// Removed behind Vetta's back, so the mapping from the session to its project is still there.
		git(repo, "worktree", "remove", "--force", created.worktreePath);

		await expect(resolveDesktopSessionConfig({ cwd: repo, sessionPath }, "other", "interactive")).rejects.toThrow(
			/has been removed/,
		);
	});

	it("keeps a session of a worktree Vetta removed under its project, and still refuses to run it", async () => {
		const created = await createProjectWorktree({ projectCwd: repo, branch: "vetta/session4" });
		await resolveDesktopSessionConfig({ cwd: repo, worktreePath: created.worktreePath }, "other", "interactive");
		const sessionPath = join(scratch, "session4.jsonl");
		writeFileSync(sessionPath, `${JSON.stringify({ type: "session", cwd: created.sessionCwd })}\n`);

		await removeManagedWorktree(created.worktreePath, true);

		expect(resolveSessionListCwd(created.sessionCwd)).toBe(repo);
		await expect(resolveDesktopSessionConfig({ cwd: repo, sessionPath }, "other", "interactive")).rejects.toThrow(
			/has been removed/,
		);
	});
});
