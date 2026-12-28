import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { VETTA_HOME_ENV } from "@vetta/action-rpc";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { WORKTREE_CLEANUP_OFF } from "../../shared/worktrees-ipc.js";
import {
	type CleanupCandidate,
	type CleanupSession,
	planWorktreeCleanup,
	runWorktreeAutoCleanup,
} from "./worktree-auto-cleanup.js";
import { createProjectWorktree, resolveWorktreeSessionCwd } from "./worktree-service.js";
import { describeWorktreeSnapshot, restoreWorktreeSnapshot } from "./worktree-snapshots.js";
import { resetWorktreeStateCache } from "./worktree-state.js";

const DAY = 24 * 60 * 60 * 1000;
const NOW = 100 * DAY;

const candidate = (path: string, daysAgo: number, extra: Partial<CleanupCandidate> = {}): CleanupCandidate => ({
	path,
	repo: "/repo",
	lastActive: NOW - daysAgo * DAY,
	protected: false,
	...extra,
});

describe("planning which worktrees to clean up", () => {
	it("does nothing while cleanup is off", () => {
		expect(planWorktreeCleanup([candidate("/a", 300)], WORKTREE_CLEANUP_OFF, NOW)).toEqual([]);
	});

	it("removes worktrees idle for longer than allowed, never a protected one", () => {
		const plan = planWorktreeCleanup(
			[candidate("/fresh", 1), candidate("/stale", 10), candidate("/pinned", 40, { protected: true })],
			{ maxKept: null, idleDays: 7 },
			NOW,
		);
		expect(plan).toEqual(["/stale"]);
	});

	it("keeps the most recently used per repository, protected ones counting toward the limit", () => {
		const plan = planWorktreeCleanup(
			[
				candidate("/a1", 1),
				candidate("/a2", 2),
				candidate("/a3", 3),
				candidate("/a-running", 9, { protected: true }),
				candidate("/b1", 50, { repo: "/other" }),
			],
			{ maxKept: 2, idleDays: null },
			NOW,
		);
		// /a-running and /a1 fill the two places of /repo; /other has only one worktree.
		expect(plan).toEqual(["/a2", "/a3"]);
	});

	it("applies both rules together", () => {
		const plan = planWorktreeCleanup(
			[candidate("/a1", 1), candidate("/a2", 2), candidate("/old", 30)],
			{ maxKept: 1, idleDays: 14 },
			NOW,
		);
		expect(plan).toEqual(["/a2", "/old"]);
	});
});

let scratch: string;
let repo: string;
let previousHome: string | undefined;

const git = (cwd: string, ...args: string[]): string =>
	execFileSync("git", args, { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();

beforeEach(() => {
	scratch = realpathSync.native(mkdtempSync(join(tmpdir(), "vetta-worktree-cleanup-")));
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
	writeFileSync(join(repo, "app.ts"), "one\n");
	git(repo, "add", "-A");
	git(repo, "commit", "-m", "initial");
});

afterEach(() => {
	if (previousHome === undefined) delete process.env[VETTA_HOME_ENV];
	else process.env[VETTA_HOME_ENV] = previousHome;
	resetWorktreeStateCache();
	rmSync(scratch, { recursive: true, force: true });
});

describe("cleaning up worktrees automatically", () => {
	it("removes the least recently used beyond the limit with a snapshot, sparing running and pinned ones", async () => {
		const made: Record<string, string> = {};
		for (const name of ["old", "older", "running", "pinned", "newest"]) {
			const created = await createProjectWorktree({ projectCwd: repo, branch: `vetta/${name}` });
			await resolveWorktreeSessionCwd(repo, created.worktreePath);
			made[name] = created.worktreePath;
		}
		writeFileSync(join(made.old, "draft.ts"), "unsaved work\n");
		const session = (name: string, daysAgo: number): CleanupSession => ({
			path: `/s/${name}.jsonl`,
			cwd: made[name],
			modifiedAt: Date.now() + 10 * DAY - daysAgo * DAY,
		});
		// Sessions date the worktrees: "newest" was used last, "older" first.
		const sessions = [
			session("newest", 0),
			session("old", 2),
			session("older", 3),
			session("running", 5),
			session("pinned", 6),
		];

		const removed = await runWorktreeAutoCleanup({
			policy: async () => ({ maxKept: 3, idleDays: null }),
			sessionsOf: async (project) => (project === repo ? sessions : []),
			runningSessionPaths: () => ["/s/running.jsonl"],
			pinnedSessionPaths: () => new Set(["/s/pinned.jsonl"]),
		});

		// Running and pinned fill two of the three places; "newest" takes the last.
		expect(removed.sort()).toEqual([made.old, made.older].sort());
		expect(existsSync(made.old)).toBe(false);
		for (const kept of ["running", "pinned", "newest"]) expect(existsSync(made[kept])).toBe(true);
		// Nothing is lost: the session that ran there can bring it back, changes included.
		expect(describeWorktreeSnapshot(made.old)?.branch).toBe("vetta/old");
		await restoreWorktreeSnapshot(made.old);
		expect(readFileSync(join(made.old, "draft.ts"), "utf8")).toBe("unsaved work\n");
		// Five worktrees made, two removed and one restored: far more git processes than Windows starts in 5 s.
	}, 30_000);

	it("leaves everything alone while cleanup is off", async () => {
		const created = await createProjectWorktree({ projectCwd: repo, branch: "vetta/kept" });

		const removed = await runWorktreeAutoCleanup({
			policy: async () => WORKTREE_CLEANUP_OFF,
			sessionsOf: async () => [],
			runningSessionPaths: () => [],
			pinnedSessionPaths: () => new Set(),
			now: () => Date.now() + 365 * DAY,
		});

		expect(removed).toEqual([]);
		expect(existsSync(created.worktreePath)).toBe(true);
	});

	it("never removes a worktree made outside Vetta", async () => {
		const outside = join(scratch, "outside");
		git(repo, "worktree", "add", "-b", "outside", outside);

		const removed = await runWorktreeAutoCleanup({
			policy: async () => ({ maxKept: null, idleDays: 1 }),
			sessionsOf: async () => [],
			runningSessionPaths: () => [],
			pinnedSessionPaths: () => new Set(),
			now: () => Date.now() + 365 * DAY,
		});

		expect(removed).toEqual([]);
		expect(existsSync(outside)).toBe(true);
	});
});
