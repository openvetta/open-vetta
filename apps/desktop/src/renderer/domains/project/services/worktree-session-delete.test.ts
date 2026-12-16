// @vitest-environment jsdom

import type { DesktopWorktreesApi } from "@preload/api-types/worktrees";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { deletableWorktree, discardSnapshotIfUnused } from "./worktree-session-delete";

const MANAGED = "/home/.vetta/worktrees/repo/vetta-abc";
const looked: string[] = [];
const describeSession = vi.fn(async (cwd: string) => {
	looked.push(cwd);
	return cwd === MANAGED
		? { worktreePath: MANAGED, branch: "vetta/abc", managed: true, dirty: false }
		: cwd === "/elsewhere/own"
			? { worktreePath: "/elsewhere/own", branch: "mine", managed: false, dirty: false }
			: null;
});

beforeEach(() => {
	looked.length = 0;
	Object.defineProperty(window, "vetta", { configurable: true, value: { worktrees: { describeSession } } });
});

describe("offering to remove a session's worktree", () => {
	it("offers a worktree Vetta made when no other session runs in it", async () => {
		const session = { path: "/s/1.jsonl", cwd: MANAGED };
		expect(await deletableWorktree(session, [session, { path: "/s/2.jsonl", cwd: "/repo" }])).toMatchObject({
			worktreePath: MANAGED,
		});
	});

	it("keeps quiet when another session still runs there", async () => {
		const session = { path: "/s/1.jsonl", cwd: MANAGED };
		expect(await deletableWorktree(session, [session, { path: "/s/2.jsonl", cwd: MANAGED }])).toBeNull();
		expect(looked).toEqual([]);
	});

	it("never offers the user's own worktree or the project directory", async () => {
		expect(await deletableWorktree({ path: "/s/1.jsonl", cwd: "/elsewhere/own" }, [])).toBeNull();
		expect(await deletableWorktree({ path: "/s/1.jsonl", cwd: "/repo" }, [])).toBeNull();
	});
});

describe("letting a removed worktree's snapshot go", () => {
	const REMOVED = "/home/.vetta/worktrees/repo/vetta-gone";
	function api(discarded: string[]): DesktopWorktreesApi {
		return {
			describeSnapshot: async (cwd: string) =>
				cwd.startsWith(REMOVED) ? { worktreePath: REMOVED, branch: "vetta/gone", at: 1 } : null,
			discardSnapshot: async (path: string) => {
				discarded.push(path);
			},
		} as Partial<DesktopWorktreesApi> as DesktopWorktreesApi;
	}

	it("discards it once no remaining session ran in that worktree", async () => {
		const discarded: string[] = [];
		await discardSnapshotIfUnused(api(discarded), `${REMOVED}/api`, [{ cwd: "/repo" }, { cwd: `${REMOVED}-2` }]);
		expect(discarded).toEqual([REMOVED]);
	});

	it("keeps it while another session can still restore it, and ignores sessions without one", async () => {
		const discarded: string[] = [];
		await discardSnapshotIfUnused(api(discarded), REMOVED, [{ cwd: `${REMOVED}/web` }]);
		await discardSnapshotIfUnused(api(discarded), "/repo", []);
		expect(discarded).toEqual([]);
	});
});
