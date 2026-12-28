import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { VETTA_HOME_ENV } from "@vetta/action-rpc";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
	createProjectWorktree,
	describeProjectWorktrees,
	removeWorktree,
	resolveWorktreeSessionCwd,
} from "./worktree-service.js";
import { describeWorktreeSnapshot, discardWorktreeSnapshot, restoreWorktreeSnapshot } from "./worktree-snapshots.js";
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
	scratch = realpathSync.native(mkdtempSync(join(tmpdir(), "vetta-worktree-snapshots-")));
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

/** A worktree with a commit on its branch, an edit, a new file, a deleted file and an ignored file. */
async function busyWorktree(branch: string): Promise<string> {
	const created = await createProjectWorktree({ projectCwd: repo, branch });
	await resolveWorktreeSessionCwd(repo, created.worktreePath);
	const path = created.worktreePath;
	write(join(path, "committed.ts"), "committed\n");
	git(path, "add", "committed.ts");
	git(path, "commit", "-m", "work");
	write(join(path, "app.ts"), "one\nedited\n");
	write(join(path, "src", "new.ts"), "new\n");
	rmSync(join(path, "old.ts"));
	write(join(path, ".env"), "SECRET=1\n");
	return path;
}

describe("removing a worktree with a snapshot and bringing it back", () => {
	it("restores committed, uncommitted, new and deleted files at the same path, on the same branch", async () => {
		const path = await busyWorktree("vetta/busy1");

		const removed = await removeWorktree(path, true, repo, true);

		expect(removed.snapshot).toBe(true);
		expect(existsSync(path)).toBe(false);
		// Its sessions find what they can bring back.
		expect(describeWorktreeSnapshot(join(path, "sub"))).toEqual({
			worktreePath: path,
			branch: "vetta/busy1",
			at: expect.any(Number),
		});
		expect(git(repo, "for-each-ref", "refs/vetta/snapshots")).not.toBe("");

		const restored = await restoreWorktreeSnapshot(path);

		expect(restored).toEqual({ worktreePath: path, branch: "vetta/busy1" });
		expect(git(path, "rev-parse", "--abbrev-ref", "HEAD")).toBe("vetta/busy1");
		expect(read(join(path, "committed.ts"))).toBe("committed\n");
		expect(read(join(path, "app.ts"))).toBe("one\nedited\n");
		expect(read(join(path, "src", "new.ts"))).toBe("new\n");
		expect(existsSync(join(path, "old.ts"))).toBe(false);
		// Ignored files are not kept: the worktree setup copies them again.
		expect(existsSync(join(path, ".env"))).toBe(false);
		// Uncommitted again, nothing staged.
		expect(
			git(path, "status", "--porcelain")
				.split("\n")
				.map((line) => line.trim())
				.sort(),
		).toEqual(["?? src/", "D old.ts", "M app.ts"]);
		expect(git(path, "diff", "--cached", "--name-only")).toBe("");
		// Listed as a worktree of the project again, and the snapshot is gone.
		expect((await describeProjectWorktrees(repo))?.worktrees.map((item) => item.path)).toEqual([path]);
		expect(describeWorktreeSnapshot(path)).toBeNull();
		expect(git(repo, "for-each-ref", "refs/vetta/snapshots")).toBe("");
	});

	it("brings a branch removal deleted back, and goes on a new branch when the old one moved on", async () => {
		const empty = (await createProjectWorktree({ projectCwd: repo, branch: "vetta/empty1" })).worktreePath;
		write(join(empty, "draft.ts"), "draft\n");
		await removeWorktree(empty, true, repo, true);
		// Nothing was committed on it, so removal deleted the branch; the snapshot still has its commit.
		expect(git(repo, "branch", "--list", "vetta/empty1")).toBe("");
		expect(await restoreWorktreeSnapshot(empty)).toEqual({ worktreePath: empty, branch: "vetta/empty1" });
		expect(read(join(empty, "draft.ts"))).toBe("draft\n");

		const moved = (await createProjectWorktree({ projectCwd: repo, branch: "feature" })).worktreePath;
		write(join(moved, "wip.ts"), "wip\n");
		await removeWorktree(moved, true, repo, true);
		write(join(repo, "later.ts"), "later\n");
		git(repo, "add", "later.ts");
		git(repo, "commit", "-m", "later");
		git(repo, "branch", "-f", "feature", "HEAD");

		const restored = await restoreWorktreeSnapshot(moved);

		expect(restored.branch).toBe("feature-restored");
		expect(read(join(moved, "wip.ts"))).toBe("wip\n");
		expect(existsSync(join(moved, "later.ts"))).toBe(false);
	});

	it("keeps no snapshot unless asked, and none of a worktree made outside Vetta", async () => {
		const plain = (await createProjectWorktree({ projectCwd: repo, branch: "vetta/plain1" })).worktreePath;
		expect((await removeWorktree(plain, true, repo)).snapshot).toBe(false);
		expect(describeWorktreeSnapshot(plain)).toBeNull();

		const outside = join(scratch, "outside");
		git(repo, "worktree", "add", "-b", "outside", outside);
		expect((await removeWorktree(outside, true, repo, true)).snapshot).toBe(false);
		expect(describeWorktreeSnapshot(outside)).toBeNull();
	});

	it("refuses to restore over something that took the path, and lets a snapshot go", async () => {
		const path = await busyWorktree("vetta/taken1");
		await removeWorktree(path, true, repo, true);
		mkdirSync(path, { recursive: true });
		await expect(restoreWorktreeSnapshot(path)).rejects.toThrow(/already at/);
		rmSync(path, { recursive: true, force: true });

		await discardWorktreeSnapshot(path);

		expect(describeWorktreeSnapshot(path)).toBeNull();
		expect(git(repo, "for-each-ref", "refs/vetta/snapshots")).toBe("");
		await expect(restoreWorktreeSnapshot(path)).rejects.toThrow(/No snapshot/);
	});
});
