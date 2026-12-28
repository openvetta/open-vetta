import { execFileSync } from "node:child_process";
import {
	chmodSync,
	existsSync,
	mkdirSync,
	mkdtempSync,
	readFileSync,
	realpathSync,
	rmSync,
	statSync,
	writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { VETTA_HOME_ENV } from "@vetta/action-rpc";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { undoWorktreeApply } from "./worktree-apply-undo.js";
import { applyWorktreeToProject, createProjectWorktree, describeSessionWorktree } from "./worktree-service.js";
import { resetWorktreeStateCache } from "./worktree-state.js";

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
	scratch = realpathSync.native(mkdtempSync(join(tmpdir(), "vetta-worktree-undo-")));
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
	write(join(repo, "gone.ts"), "gone\n");
	write(join(repo, "run.sh"), "echo run\n");
	chmodSync(join(repo, "run.sh"), 0o755);
	git(repo, "add", "-A");
	git(repo, "commit", "-m", "initial");
});

afterEach(() => {
	if (previousHome === undefined) delete process.env[VETTA_HOME_ENV];
	else process.env[VETTA_HOME_ENV] = previousHome;
	resetWorktreeStateCache();
	rmSync(scratch, { recursive: true, force: true });
});

/** A worktree that edits, merges into, adds and deletes files, applied to a project with its own uncommitted edit. */
async function applied(): Promise<string> {
	const created = await createProjectWorktree({ projectCwd: repo, branch: "vetta/undo1" });
	const wt = created.worktreePath;
	write(join(wt, "app.ts"), "one\ntwo\nthree\nfour\nFIVE\n");
	write(join(wt, "new.ts"), "new\n");
	rmSync(join(wt, "gone.ts"));
	write(join(wt, "run.sh"), "echo changed\n");
	// The project directory has an uncommitted edit of its own in the same file: the apply merges.
	write(join(repo, "app.ts"), "ONE\ntwo\nthree\nfour\nfive\n");
	const result = await applyWorktreeToProject(wt);
	expect(result.applied.sort()).toEqual(["app.ts", "gone.ts", "new.ts", "run.sh"]);
	expect(read(join(repo, "app.ts"))).toBe("ONE\ntwo\nthree\nfour\nFIVE\n");
	return wt;
}

describe("undoing an apply to the project directory", () => {
	it("puts every file back as it was, the project's own edits included, and only once", async () => {
		const wt = await applied();
		expect((await describeSessionWorktree(wt))?.applied?.undoable).toBe(true);

		const undone = await undoWorktreeApply(wt, false);

		expect(undone).toEqual({
			status: "undone",
			projectRoot: repo,
			restored: expect.arrayContaining(["app.ts", "gone.ts", "new.ts", "run.sh"]),
		});
		expect(read(join(repo, "app.ts"))).toBe("ONE\ntwo\nthree\nfour\nfive\n");
		expect(read(join(repo, "gone.ts"))).toBe("gone\n");
		expect(existsSync(join(repo, "new.ts"))).toBe(false);
		expect(read(join(repo, "run.sh"))).toBe("echo run\n");
		// Windows has no executable bit.
		if (process.platform !== "win32") expect(statSync(join(repo, "run.sh")).mode & 0o111).not.toBe(0);
		// The worktree keeps its changes; the project directory is back to its own state.
		expect(read(join(wt, "new.ts"))).toBe("new\n");
		expect(git(repo, "status", "--porcelain")).toBe("M app.ts");
		// Undone means no longer applied, and there is nothing more to undo.
		expect((await describeSessionWorktree(wt))?.applied).toBeNull();
		expect(await undoWorktreeApply(wt, false)).toEqual({ status: "unavailable" });
	});

	it("asks before overwriting files changed after the apply, and overwrites them only when told to", async () => {
		const wt = await applied();
		write(join(repo, "new.ts"), "edited after the apply\n");

		expect(await undoWorktreeApply(wt, false)).toEqual({ status: "changed", files: ["new.ts"] });
		// Nothing was touched.
		expect(read(join(repo, "new.ts"))).toBe("edited after the apply\n");
		expect(existsSync(join(repo, "gone.ts"))).toBe(false);

		expect((await undoWorktreeApply(wt, true)).status).toBe("undone");
		expect(existsSync(join(repo, "new.ts"))).toBe(false);
		expect(read(join(repo, "gone.ts"))).toBe("gone\n");
	});

	it("has nothing to undo before any apply, or after one that changed nothing", async () => {
		const created = await createProjectWorktree({ projectCwd: repo, branch: "vetta/undo2" });
		expect(await undoWorktreeApply(created.worktreePath, false)).toEqual({ status: "unavailable" });

		await applyWorktreeToProject(created.worktreePath);

		expect((await describeSessionWorktree(created.worktreePath))?.applied?.undoable).toBe(false);
		expect(await undoWorktreeApply(created.worktreePath, false)).toEqual({ status: "unavailable" });
	});
});
