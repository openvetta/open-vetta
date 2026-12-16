import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { VETTA_HOME_ENV } from "@vetta/action-rpc";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { sessionWorktreeLabel } from "./session-worktree-label.js";
import { rememberWorktreeSession, resetWorktreeStateCache } from "./worktree-state.js";

let scratch: string;
let repo: string;
let previousHome: string | undefined;

const git = (cwd: string, ...args: string[]): string =>
	execFileSync("git", args, { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();

beforeEach(() => {
	scratch = realpathSync(mkdtempSync(join(tmpdir(), "vetta-worktree-label-")));
	previousHome = process.env[VETTA_HOME_ENV];
	process.env[VETTA_HOME_ENV] = join(scratch, "home");
	resetWorktreeStateCache();
	repo = join(scratch, "project");
	mkdirSync(join(repo, "apps", "web"), { recursive: true });
	git(repo, "init", "-b", "main");
	git(repo, "config", "user.name", "Fixture");
	git(repo, "config", "user.email", "fixture@example.com");
	git(repo, "config", "commit.gpgsign", "false");
	git(repo, "config", "core.hooksPath", join(repo, "no-hooks"));
	writeFileSync(join(repo, "apps", "web", "index.ts"), "web\n");
	git(repo, "add", "-A");
	git(repo, "commit", "-m", "initial");
});

afterEach(() => {
	if (previousHome === undefined) delete process.env[VETTA_HOME_ENV];
	else process.env[VETTA_HOME_ENV] = previousHome;
	resetWorktreeStateCache();
	rmSync(scratch, { recursive: true, force: true });
});

describe("sessionWorktreeLabel", () => {
	it("names the branch of a worktree session, and says when its worktree is gone", () => {
		const project = join(repo, "apps", "web");
		const worktree = join(scratch, "wt");
		git(repo, "worktree", "add", "-b", "vetta/fix-login", worktree);
		const sessionCwd = join(worktree, "apps", "web");
		expect(sessionWorktreeLabel(sessionCwd)).toBeUndefined();

		rememberWorktreeSession(sessionCwd, project);
		expect(sessionWorktreeLabel(sessionCwd)).toEqual({ branch: "vetta/fix-login" });
		expect(sessionWorktreeLabel(project)).toBeUndefined();

		git(worktree, "checkout", "--detach");
		expect(sessionWorktreeLabel(sessionCwd)).toEqual({});

		git(repo, "worktree", "remove", worktree);
		expect(sessionWorktreeLabel(sessionCwd)).toEqual({ removed: true });
	});
});
