// @vitest-environment jsdom
import { act, cleanup, renderHook } from "@testing-library/react";
import { activeSessionAtom, confirmDialogAtom, sessionsMapAtom } from "@shared/store/atoms";
import { toastsAtom } from "@shared/store/toast-atoms";
import { getDefaultStore } from "jotai";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ApplyToProjectResult, SessionWorktree, UndoApplyResult } from "@/shared/worktrees-ipc";
import { useApplyWorktree, useUndoApply } from "./worktree-apply";
import { useRemoveWorktree } from "./worktree-cleanup";
import { worktreeWrapUpAtom } from "./WorktreeWrapUpStage";

vi.mock("react-i18next", () => ({
	useTranslation: () => ({
		t: (key: string, values?: Record<string, unknown>) =>
			values ? `${key} ${Object.values(values).join(" ")}` : key,
	}),
}));

const navigations: unknown[] = [];
vi.mock("@tanstack/react-router", () => ({
	useNavigate: () => (options: unknown) => {
		navigations.push(options);
		// 跳转那一刻页面上还是哪个会话：根路由守卫只在「/」上没有会话时才会把人带去「对话」。
		onScreenWhenNavigating.push(getDefaultStore().get(activeSessionAtom)?.sessionPath ?? null);
		return Promise.resolve();
	},
}));
const onScreenWhenNavigating: Array<string | null> = [];

const PROJECT = "/work/widgets";
const WORKTREE = "/home/.vetta/worktrees/widgets-1/vetta-login";
const IN_WORKTREE = "/s/login.jsonl";
const IN_SUBDIR = "/s/login-api.jsonl";
const IN_PROJECT = "/s/main.jsonl";

const worktree = (patch: Partial<SessionWorktree> = {}): SessionWorktree => ({
	worktreePath: WORKTREE,
	branch: "vetta/login",
	managed: true,
	dirty: false,
	aheadCommits: 0,
	projectCwd: PROJECT,
	applied: null,
	...patch,
});

function mockApi(
	state: SessionWorktree,
	options: { running?: string[]; apply?: ApplyToProjectResult; undo?: UndoApplyResult[] } = {},
) {
	const done: string[] = [];
	Object.defineProperty(window, "vetta", {
		configurable: true,
		value: {
			config: { get: async () => ({ projects: [], archivedProjects: [] }), onProjectsChanged: () => () => {} },
			conversationTags: { forgetConversations: async () => undefined },
			im: { onSessionChanged: () => () => {} },
			session: {
				delete: async (path: string) => {
					done.push(`delete ${path}`);
				},
				listRunning: async () => options.running ?? [],
				listSessions: async () => [],
				onSessionsChanged: () => () => {},
			},
			worktrees: {
				describeSession: async () => state,
				// 与主进程一致：只有 Vetta 建的 worktree 会按要求留快照。
				remove: async (path: string, flags?: { force?: boolean; snapshot?: boolean }) => {
					const snapshot = flags?.snapshot === true && state.managed;
					done.push(`remove ${path} force=${flags?.force === true}${snapshot ? " snapshot" : ""}`);
					return { branchDeleted: true, snapshot };
				},
				applyToProject: async () => options.apply,
				undoApply: async (path: string, flags?: { force?: boolean }) => {
					done.push(`undo ${path} force=${flags?.force === true}`);
					return options.undo?.shift() ?? { status: "unavailable" };
				},
			},
		},
	});
	return { done };
}

const store = getDefaultStore();

beforeEach(() => {
	navigations.length = 0;
	onScreenWhenNavigating.length = 0;
	store.set(confirmDialogAtom, null);
	store.set(toastsAtom, []);
	store.set(activeSessionAtom, null);
	store.set(worktreeWrapUpAtom, null);
	store.set(
		sessionsMapAtom,
		new Map([
			[
				PROJECT,
				[
					{ id: "a", path: IN_WORKTREE, cwd: WORKTREE, firstMessage: "login", modifiedAt: 1 },
					{ id: "b", path: IN_SUBDIR, cwd: `${WORKTREE}/api`, firstMessage: "api", modifiedAt: 2 },
					{ id: "c", path: IN_PROJECT, cwd: PROJECT, firstMessage: "main", modifiedAt: 3 },
				],
			],
		]),
	);
});
afterEach(cleanup);

async function askToRemove(projectCwd = PROJECT): Promise<void> {
	const { result } = renderHook(() => useRemoveWorktree());
	await act(() => result.current({ worktreePath: WORKTREE, projectCwd }));
}

describe("removing a worktree when done with it", () => {
	it("says nothing is lost once everything was applied, keeps a snapshot and keeps its sessions", async () => {
		const { done } = mockApi(worktree({ dirty: true, applied: { at: 1, current: true, unresolved: 0, undoable: false } }));
		await askToRemove();

		const dialog = store.get(confirmDialogAtom);
		expect(dialog?.message).toContain("worktreeCleanup.sessionsKept 2");
		expect(dialog?.message).toContain("worktreeCleanup.safe");
		expect(dialog?.message).not.toContain("worktreeCleanup.dirty");
		expect(dialog?.confirmLabel).toBe("worktreeCleanup.confirm");
		expect(done).toEqual([]);

		await act(async () => dialog?.onConfirm(false));

		await vi.waitFor(() => expect(done).toEqual([`remove ${WORKTREE} force=true snapshot`]));
		// 会话留在项目下，打开时可以从快照恢复 worktree。
		expect(store.get(sessionsMapAtom).get(PROJECT)?.map((session) => session.path)).toEqual([
			IN_WORKTREE,
			IN_SUBDIR,
			IN_PROJECT,
		]);
		expect(store.get(toastsAtom).at(-1)?.message).toBe("worktreeCleanup.removedKeptSessions 2");
	});

	it("takes the sessions of a worktree made elsewhere with it: there is no snapshot to restore", async () => {
		const { done } = mockApi(worktree({ managed: false, dirty: true }));
		await askToRemove();
		const dialog = store.get(confirmDialogAtom);
		expect(dialog?.message).toContain("worktreeCleanup.sessions 2");
		expect(dialog?.confirmLabel).toBe("worktreeCleanup.confirmWithSessions");

		await act(async () => dialog?.onConfirm(false));

		await vi.waitFor(() =>
			expect(done).toEqual([`remove ${WORKTREE} force=true`, `delete ${IN_WORKTREE}`, `delete ${IN_SUBDIR}`]),
		);
		expect(store.get(sessionsMapAtom).get(PROJECT)?.map((session) => session.path)).toEqual([IN_PROJECT]);
		expect(store.get(toastsAtom).at(-1)?.message).toBe("worktreeCleanup.removedSessions 2");
	});

	it("warns about changes not yet applied, and about files an apply left to merge", async () => {
		mockApi(worktree({ dirty: true }));
		await askToRemove();
		// Vetta 建的会先存快照，改动能从会话恢复。
		expect(store.get(confirmDialogAtom)?.message).toContain("worktreeCleanup.dirtySnapshot");

		mockApi(worktree({ dirty: true, managed: false, applied: { at: 1, current: false, unresolved: 0, undoable: false } }));
		await askToRemove();
		expect(store.get(confirmDialogAtom)?.message).toContain("worktreeCleanup.dirty");
		expect(store.get(confirmDialogAtom)?.message).not.toContain("worktreeCleanup.dirtySnapshot");

		mockApi(worktree({ applied: { at: 1, current: true, unresolved: 3, undoable: false } }));
		await askToRemove();
		expect(store.get(confirmDialogAtom)?.message).toContain("worktreeCleanup.unresolved 3");
	});

	it("removes a clean worktree with nothing the project lacks right away, without asking", async () => {
		const { done } = mockApi(worktree());
		await askToRemove();

		expect(store.get(confirmDialogAtom)).toBeNull();
		await vi.waitFor(() => expect(done).toEqual([`remove ${WORKTREE} force=true snapshot`]));
	});

	it("asks first when its branch has commits the project directory lacks, and says where they stay", async () => {
		const { done } = mockApi(worktree({ aheadCommits: 2 }));
		await askToRemove();
		expect(store.get(confirmDialogAtom)?.message).toContain("worktreeCleanup.ahead 2 vetta/login");
		expect(done).toEqual([]);

		mockApi(worktree({ branch: null, aheadCommits: 1 }));
		await askToRemove();
		expect(store.get(confirmDialogAtom)?.message).toContain("worktreeCleanup.aheadDetached 1");

		// 算不出领先多少时也先问。
		store.set(confirmDialogAtom, null);
		mockApi(worktree({ aheadCommits: null }));
		await askToRemove();
		expect(store.get(confirmDialogAtom)).not.toBeNull();
	});

	it("removes a worktree made elsewhere too, saying its branch stays", async () => {
		mockApi(worktree({ managed: false, dirty: true }));
		await askToRemove();
		const message = store.get(confirmDialogAtom)?.message;
		expect(message).toContain("worktreeCleanup.messageExternal");
		expect(message).not.toContain("worktreeCleanup.message ");
	});

	it("never removes the worktree the project directory itself sits in", async () => {
		const { done } = mockApi(worktree({ dirty: true }));
		await askToRemove(`${WORKTREE}/packages/app`);

		expect(store.get(confirmDialogAtom)).toBeNull();
		expect(done).toEqual([]);
	});

	it("leaves a worktree alone while one of its sessions is running", async () => {
		const { done } = mockApi(worktree(), { running: [IN_SUBDIR] });
		await askToRemove();

		expect(store.get(confirmDialogAtom)).toBeNull();
		expect(store.get(toastsAtom).at(-1)?.message).toBe("worktreeCleanup.running");
		expect(done).toEqual([]);
	});

	it("goes back to the project when the conversation on screen was in it", async () => {
		mockApi(worktree({ dirty: true }));
		store.set(activeSessionAtom, { cwd: WORKTREE, runtimeId: "runtime-1", sessionPath: IN_WORKTREE });
		await askToRemove();

		await act(async () => store.get(confirmDialogAtom)?.onConfirm(false));

		await vi.waitFor(() =>
			expect(navigations).toEqual([{ to: "/new-session/$cwd", params: { cwd: encodeURIComponent(PROJECT) } }]),
		);
		expect(onScreenWhenNavigating).toEqual([IN_WORKTREE]);
		await vi.waitFor(() => expect(store.get(activeSessionAtom)).toBeNull());
	});

	it("opens the wrap-up stage right after a clean apply instead of a passing notice", async () => {
		mockApi(worktree({ applied: { at: 1, current: true, unresolved: 0, undoable: false } }), {
			apply: { projectRoot: PROJECT, applied: ["app.ts"], conflicts: [], unmerged: [], skipped: [] },
		});
		const { result } = renderHook(() => useApplyWorktree());

		await act(() =>
			result.current({ worktreePath: WORKTREE, branch: "vetta/login", projectCwd: PROJECT, managed: true }),
		);

		expect(store.get(worktreeWrapUpAtom)).toEqual({
			worktreePath: WORKTREE,
			projectCwd: PROJECT,
			reason: "applied",
			files: 1,
			skipped: [],
		});
		expect(store.get(toastsAtom)).toEqual([]);
	});

	it("keeps a worktree made elsewhere to a notice, since Vetta does not remove it", async () => {
		mockApi(worktree({ managed: false }), {
			apply: { projectRoot: PROJECT, applied: ["app.ts"], conflicts: [], unmerged: [], skipped: [] },
		});
		const { result } = renderHook(() => useApplyWorktree());

		await act(() =>
			result.current({ worktreePath: WORKTREE, branch: "vetta/login", projectCwd: PROJECT, managed: false }),
		);

		expect(store.get(worktreeWrapUpAtom)).toBeNull();
		expect(store.get(toastsAtom).at(-1)?.title).toBe("worktreeBadge.applied 1");
	});

	it("does not wrap up while conflicts are still to be merged", async () => {
		mockApi(worktree(), {
			apply: { projectRoot: PROJECT, applied: ["app.ts"], conflicts: ["web.ts"], unmerged: [], skipped: [] },
		});
		const { result } = renderHook(() => useApplyWorktree());

		await act(() =>
			result.current({ worktreePath: WORKTREE, branch: "vetta/login", projectCwd: PROJECT, managed: true }),
		);

		expect(store.get(confirmDialogAtom)?.confirmLabel).toBe("worktreeBadge.resolveWithAgent");
		expect(store.get(worktreeWrapUpAtom)).toBeNull();
	});

	it("undoes the last apply after asking, and asks again before overwriting files changed since", async () => {
		const { done } = mockApi(worktree(), {
			undo: [
				{ status: "changed", files: ["web.ts"] },
				{ status: "undone", projectRoot: PROJECT, restored: ["app.ts", "web.ts"] },
			],
		});
		const { result } = renderHook(() => useUndoApply());

		act(() => result.current(WORKTREE));
		expect(store.get(confirmDialogAtom)?.title).toBe("worktreeBadge.undoConfirmTitle");
		expect(done).toEqual([]);

		await act(async () => store.get(confirmDialogAtom)?.onConfirm(false));
		await vi.waitFor(() => expect(store.get(confirmDialogAtom)?.confirmLabel).toBe("worktreeBadge.undoAnyway"));
		expect(store.get(confirmDialogAtom)?.message).toContain("web.ts");
		expect(done).toEqual([`undo ${WORKTREE} force=false`]);

		await act(async () => store.get(confirmDialogAtom)?.onConfirm(false));

		await vi.waitFor(() => expect(store.get(toastsAtom).at(-1)?.title).toBe("worktreeBadge.undone 2"));
		expect(done).toEqual([`undo ${WORKTREE} force=false`, `undo ${WORKTREE} force=true`]);
	});
});
