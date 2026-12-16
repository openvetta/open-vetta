import { describe, expect, it } from "vitest";
import { WORKTREE_REMOVED_ERROR } from "../../shared/worktrees-ipc.js";
import { toRemoteError, WORKTREE_REMOVED_REMOTE_MESSAGE } from "./remote-error-mapping.js";

describe("toRemoteError", () => {
	it("tells the phone a session's worktree is gone without sending the path", () => {
		const error = toRemoteError(new Error(`${WORKTREE_REMOVED_ERROR}/Users/me/.vetta/worktrees/repo/vetta-abc`));
		expect(error).toEqual({ code: "not_found", message: WORKTREE_REMOVED_REMOTE_MESSAGE, retryable: false });
		expect(error.message).not.toContain("/Users/me");
	});
});
