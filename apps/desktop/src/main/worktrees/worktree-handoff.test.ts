import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { VETTA_HOME_ENV } from "@vetta/action-rpc";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { type HandoffPorts, handoffSession } from "./worktree-handoff.js";
import { createProjectWorktree, describeSessionWorktree } from "./worktree-service.js";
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
	scratch = realpathSync.native(mkdtempSync(join(tmpdir(), "vetta-worktree-handoff-")));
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
	write(join(repo, "app.ts"), "one\n");
	write(join(repo, "old.ts"), "old\n");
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

const SESSION = "/s/session.conversation.jsonl";

/** A session file reduced to its run directory, and a runtime that may or may not be running it. */
function ports(cwd: string, running: string[] = []): HandoffPorts & { cwd(): string } {
	let current = cwd;
	return {
		cwd: () => current,
		runningSessionPaths: () => running,
		readSessionCwd: async () => current,
		relocateSession: async (_path, next) => {
			current = next;
		},
	};
}

describe("moving a session between the project directory and a worktree", () => {
	it("takes the project directory's uncommitted changes into a new worktree, leaving the project as it was", async () => {
		write(join(repo, "app.ts"), "one\nedited\n");
		write(join(repo, "src", "new.ts"), "new\n");
		rmSync(join(repo, "old.ts"));
		write(join(repo, ".env"), "SECRET=1\n");
		const created = await createProjectWorktree({ projectCwd: repo, branch: "vetta/moved1" });
		const session = ports(repo);

		const result = await handoffSession(SESSION, { kind: "worktree", worktreePath: created.worktreePath }, session);

		expect(result).toEqual({
			cwd: created.sessionCwd,
			projectCwd: repo,
			carried: expect.arrayContaining(["app.ts", "src/new.ts", "old.ts"]),
			apply: null,
		});
		expect(session.cwd()).toBe(created.sessionCwd);
		// Still listed under the project.
		expect(projectCwdForWorktreeSession(created.sessionCwd)).toBe(repo);
		const wt = created.worktreePath;
		expect(read(join(wt, "app.ts"))).toBe("one\nedited\n");
		expect(read(join(wt, "src", "new.ts"))).toBe("new\n");
		expect(existsSync(join(wt, "old.ts"))).toBe(false);
		// Ignored files follow the worktree setup's copy list, not the handoff.
		expect(existsSync(join(wt, ".env"))).toBe(false);
		// Other sessions may run in the project directory: it keeps its changes.
		expect(read(join(repo, "app.ts"))).toBe("one\nedited\n");
	});

	it("brings a session back to the project directory with the worktree's changes applied there", async () => {
		const created = await createProjectWorktree({ projectCwd: repo, branch: "vetta/back1" });
		const session = ports(repo);
		await handoffSession(SESSION, { kind: "worktree", worktreePath: created.worktreePath }, session);
		write(join(created.worktreePath, "app.ts"), "one\nfrom the worktree\n");

		const result = await handoffSession(SESSION, { kind: "project" }, session);

		expect(session.cwd()).toBe(repo);
		expect(result.cwd).toBe(repo);
		expect(result.apply?.applied).toEqual(["app.ts"]);
		expect(read(join(repo, "app.ts"))).toBe("one\nfrom the worktree\n");
		// The worktree stays, now fully applied.
		expect((await describeSessionWorktree(created.worktreePath))?.applied).toMatchObject({ current: true });
	});

	it("never moves a running session, nor one into a worktree on another commit", async () => {
		const created = await createProjectWorktree({ projectCwd: repo, branch: "vetta/busy1" });
		await expect(
			handoffSession(SESSION, { kind: "worktree", worktreePath: created.worktreePath }, ports(repo, [SESSION])),
		).rejects.toThrow(/running/);

		write(join(created.worktreePath, "ahead.ts"), "ahead\n");
		git(created.worktreePath, "add", "-A");
		git(created.worktreePath, "commit", "-m", "ahead");
		const session = ports(repo);
		await expect(
			handoffSession(SESSION, { kind: "worktree", worktreePath: created.worktreePath }, session),
		).rejects.toThrow(/not on the project directory's commit/);
		expect(session.cwd()).toBe(repo);
	});

	it("refuses to move a project-directory session back, or a session into a directory that is not the project's worktree", async () => {
		await expect(handoffSession(SESSION, { kind: "project" }, ports(repo))).rejects.toThrow(
			/already runs in the project/,
		);
		const elsewhere = join(scratch, "elsewhere");
		mkdirSync(elsewhere);
		await expect(handoffSession(SESSION, { kind: "worktree", worktreePath: elsewhere }, ports(repo))).rejects.toThrow(
			/Not a worktree/,
		);
	});
});
