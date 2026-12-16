// @vitest-environment jsdom

import { beforeEach, describe, expect, it, vi } from "vitest";
import { deletableWorktree } from "./worktree-session-delete";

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
