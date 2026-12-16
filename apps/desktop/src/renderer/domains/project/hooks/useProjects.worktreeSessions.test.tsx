// @vitest-environment jsdom
import { act, renderHook } from "@testing-library/react";
import { conversationBucketCwd } from "@shared/store/atoms";
import { describe, expect, it, vi } from "vitest";
import { useProjectActions } from "./useProjects";

/**
 * worktree 会话（ADR-0172）运行在项目目录之外，侧边栏却要把它列在项目下：发送时的乐观行、
 * 自动改名、刷新列表都按运行目录找 bucket，所以列出项目会话时要记住运行目录属于哪个项目。
 */

const PROJECT = "/work/widgets";
const WORKTREE = "/home/.vetta/worktrees/widgets/vetta-fix-login";

vi.stubGlobal(
	"window",
	Object.assign(globalThis.window, {
		vetta: {
			config: {
				get: async () => ({ projects: [], archivedProjects: [], defaultConversationCwd: "" }),
				onProjectsChanged: () => () => {},
			},
			session: {
				listSessions: async (cwd: string) =>
					cwd === PROJECT
						? [
								{ id: "a", path: `${PROJECT}/.s/a.jsonl`, cwd: WORKTREE, firstMessage: "fix login", modifiedAt: 1 },
								{ id: "b", path: `${PROJECT}/.s/b.jsonl`, cwd: `${PROJECT}/apps/web`, firstMessage: "web", modifiedAt: 2 },
							]
						: [],
				onSessionsChanged: () => () => {},
			},
			im: { onSessionChanged: () => () => {} },
		},
	}),
);

describe("worktree sessions in the sidebar", () => {
	it("files a session running in a worktree under the project it was listed for", async () => {
		expect(conversationBucketCwd(WORKTREE, "")).toBe(WORKTREE);
		const { result } = renderHook(() => useProjectActions());

		await act(async () => {
			await result.current.loadSessions(PROJECT);
		});

		expect(conversationBucketCwd(WORKTREE, "")).toBe(PROJECT);
		// 项目里的子目录不是 worktree，照旧原样。
		expect(conversationBucketCwd(`${PROJECT}/apps/web`, "")).toBe(`${PROJECT}/apps/web`);
	});
});
