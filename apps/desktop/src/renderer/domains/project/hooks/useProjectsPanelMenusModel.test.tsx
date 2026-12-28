// @vitest-environment jsdom
import { confirmDialogAtom } from "@shared/store/atoms";
import { createStore, Provider } from "jotai";
import type { PropsWithChildren } from "react";
import { act, renderHook } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type { ProjectsPanelModel } from "../components/sidebar/projects/panel/types";
import { useProjectsPanelMenusModel } from "./useProjectsPanelMenusModel";

vi.mock("react-i18next", () => ({
	useTranslation: () => ({ t: (key: string) => key }),
}));

// 删除确认后还要摘掉该会话的标签标注，走 preload 的 conversationTags 通道。
const forgetConversations = vi.fn();
const WORKTREE = "/home/.vetta/worktrees/repo/vetta-abc";
// 运行在 Vetta 建的 worktree 里的会话，删除时可以顺带删 worktree（ADR-0172）。
const removedWorktrees: string[] = [];
let worktreeState: { dirty: boolean; applied: { at: number; current: boolean; unresolved: number; undoable: boolean } | null } = {
	dirty: false,
	applied: null,
};
vi.stubGlobal(
	"window",
	Object.assign(globalThis.window, {
		vetta: {
			conversationTags: { forgetConversations },
			worktrees: {
				describeSession: async (cwd: string) =>
					cwd === WORKTREE ? { worktreePath: WORKTREE, branch: "vetta/abc", managed: true, ...worktreeState } : null,
				// 普通会话没有留下已删除 worktree 的快照。
				describeSnapshot: async () => null,
				remove: async (path: string) => {
					removedWorktrees.push(path);
					return { branchDeleted: true };
				},
			},
		},
	}),
);

const worktreeSession = {
	id: "worktree-session",
	path: "/sessions/worktree.jsonl",
	cwd: WORKTREE,
	firstMessage: "Try a redesign",
	modifiedAt: 1,
};

const conversationSession = {
	id: "conversation-session",
	path: "C:/sessions/conversation.jsonl",
	cwd: "C:/conversation/one",
	firstMessage: "Plan the release",
	modifiedAt: 1,
};

function model(deleteSession: ReturnType<typeof vi.fn>): ProjectsPanelModel {
	return {
		defaultConversationFilter: "conversation",
		clawProject: undefined,
		clawSessions: [],
		projectSessions: () => [],
		defaultSessions: [],
		actions: { deleteSession },
	} as unknown as ProjectsPanelModel;
}

describe("useProjectsPanelMenusModel", () => {
	it("asks for confirmation before deleting a session and deletes only after confirmation", () => {
		const store = createStore();
		const deleteSession = vi.fn();
		const wrapper = ({ children }: PropsWithChildren): JSX.Element => <Provider store={store}>{children}</Provider>;
		const { result } = renderHook(() => useProjectsPanelMenusModel(model(deleteSession)), { wrapper });

		act(() => result.current.actions.deleteSession(conversationSession));

		const confirmation = store.get(confirmDialogAtom);
		expect(deleteSession).not.toHaveBeenCalled();
		expect(confirmation).toMatchObject({
			title: "sidebar.dialogs.deleteSessionTitle",
			message: "sidebar.dialogs.deleteSessionMessage",
			confirmLabel: "sidebar.dialogs.deleteConfirm",
			variant: "danger",
		});

		act(() => confirmation?.onConfirm(false));
		expect(deleteSession).toHaveBeenCalledWith(conversationSession);
	});

	it("offers to remove the worktree a session ran in, ticked when it has nothing uncommitted", async () => {
		const store = createStore();
		const deleted: unknown[] = [];
		const deleteSession = vi.fn((session: unknown) => deleted.push(session));
		const wrapper = ({ children }: PropsWithChildren): JSX.Element => <Provider store={store}>{children}</Provider>;
		const { result } = renderHook(() => useProjectsPanelMenusModel(model(deleteSession)), { wrapper });

		act(() => result.current.actions.deleteSession(worktreeSession));
		await vi.waitFor(() =>
			expect(store.get(confirmDialogAtom)?.checkbox).toEqual({
				label: "sidebar.dialogs.deleteWorktree",
				checked: true,
			}),
		);

		await act(async () => store.get(confirmDialogAtom)?.onConfirm(true));
		expect(deleted).toEqual([worktreeSession]);
		await vi.waitFor(() => expect(removedWorktrees).toEqual([WORKTREE]));
	});

	it("ticks removing the worktree when its uncommitted changes were all applied, and not before", async () => {
		const checkboxFor = async (state: typeof worktreeState) => {
			worktreeState = state;
			const store = createStore();
			const wrapper = ({ children }: PropsWithChildren): JSX.Element => <Provider store={store}>{children}</Provider>;
			const { result, unmount } = renderHook(() => useProjectsPanelMenusModel(model(vi.fn())), { wrapper });
			act(() => result.current.actions.deleteSession(worktreeSession));
			await vi.waitFor(() => expect(store.get(confirmDialogAtom)?.checkbox).toBeDefined());
			unmount();
			return store.get(confirmDialogAtom)?.checkbox;
		};

		expect(await checkboxFor({ dirty: true, applied: { at: 1, current: true, unresolved: 0, undoable: false } })).toEqual({
			label: "sidebar.dialogs.deleteWorktree",
			checked: true,
		});
		expect(await checkboxFor({ dirty: true, applied: { at: 1, current: false, unresolved: 0, undoable: false } })).toEqual({
			label: "sidebar.dialogs.deleteWorktreeDirty",
			checked: false,
		});
		worktreeState = { dirty: false, applied: null };
	});
});
