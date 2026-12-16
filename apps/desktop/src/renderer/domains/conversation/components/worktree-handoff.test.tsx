// @vitest-environment jsdom
import { act, cleanup, renderHook } from "@testing-library/react";
import { activeSessionAtom, confirmDialogAtom, openSessionFnRef, sessionsMapAtom } from "@shared/store/atoms";
import { toastsAtom } from "@shared/store/toast-atoms";
import { getDefaultStore } from "jotai";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { SessionHandoffResult, SessionHandoffTarget } from "@/shared/worktrees-ipc";
import { useSessionHandoff } from "./worktree-handoff";

vi.mock("react-i18next", () => ({
	useTranslation: () => ({
		t: (key: string, values?: Record<string, unknown>) =>
			values ? `${key} ${Object.values(values).join(" ")}` : key,
	}),
}));

const PROJECT = "/work/widgets";
const WORKTREE = "/home/.vetta/worktrees/widgets-1/vetta-abc123";
const SESSION = { path: "/s/login.conversation.jsonl", cwd: PROJECT };

function mockApi(options: { running?: string[]; handoff?: (target: SessionHandoffTarget) => SessionHandoffResult }) {
	const calls: string[] = [];
	Object.defineProperty(window, "vetta", {
		configurable: true,
		value: {
			config: { get: async () => ({ projects: [], archivedProjects: [] }), onProjectsChanged: () => () => {} },
			im: { onSessionChanged: () => () => {} },
			session: {
				listRunning: async () => options.running ?? [],
				listSessions: async () => {
					calls.push("list");
					return [];
				},
				onSessionsChanged: () => () => {},
			},
			worktrees: {
				create: async () => {
					calls.push("create");
					return { worktreePath: WORKTREE, sessionCwd: WORKTREE, branch: "vetta/abc123" };
				},
				readSetup: async () => null,
				remove: async (path: string) => {
					calls.push(`remove ${path}`);
					return { branchDeleted: true, snapshot: false };
				},
				handoff: async (sessionPath: string, target: SessionHandoffTarget) => {
					calls.push(`handoff ${sessionPath} ${target.kind === "worktree" ? target.worktreePath : "project"}`);
					if (!options.handoff) throw new Error("not on the project directory's commit");
					return options.handoff(target);
				},
			},
		},
	});
	return { calls };
}

const store = getDefaultStore();
const opened: Array<[string, string | undefined]> = [];

beforeEach(() => {
	opened.length = 0;
	store.set(confirmDialogAtom, null);
	store.set(toastsAtom, []);
	store.set(activeSessionAtom, { cwd: PROJECT, sessionPath: SESSION.path, runtimeId: "runtime-1" });
	store.set(sessionsMapAtom, new Map([[PROJECT, []]]));
	openSessionFnRef.current = async (cwd, sessionPath) => {
		opened.push([cwd, sessionPath]);
	};
});
afterEach(() => {
	cleanup();
	openSessionFnRef.current = null;
});

const lastToast = () => store.get(toastsAtom).at(-1);

describe("moving a session between the project directory and a worktree", () => {
	it("creates a worktree, moves the session in with its changes, and reopens it there", async () => {
		const { calls } = mockApi({
			handoff: () => ({ cwd: WORKTREE, projectCwd: PROJECT, carried: ["app.ts", "new.ts"], apply: null }),
		});
		const { result } = renderHook(() => useSessionHandoff());

		await act(() => result.current.toNewWorktree(SESSION, PROJECT));
		expect(store.get(confirmDialogAtom)?.title).toBe("worktreeHandoff.toWorktreeTitle");
		expect(calls).toEqual([]);

		await act(async () => store.get(confirmDialogAtom)?.onConfirm(false));

		await vi.waitFor(() => expect(lastToast()?.title).toBe("worktreeHandoff.movedToWorktree vetta/abc123"));
		expect(calls).toEqual(["create", `handoff ${SESSION.path} ${WORKTREE}`, "list"]);
		expect(lastToast()?.message).toBe("worktreeHandoff.carried 2");
		expect(opened).toEqual([[PROJECT, SESSION.path]]);
	});

	it("removes the fresh worktree again when the session could not be moved into it", async () => {
		const { calls } = mockApi({});
		const { result } = renderHook(() => useSessionHandoff());

		await act(() => result.current.toNewWorktree(SESSION, PROJECT));
		await act(async () => store.get(confirmDialogAtom)?.onConfirm(false));

		await vi.waitFor(() => expect(calls).toContain(`remove ${WORKTREE}`));
		expect(store.get(toastsAtom).some((toast) => toast.title === "worktreeHandoff.failed")).toBe(true);
		expect(opened).toEqual([]);
	});

	it("moves a session back to the project directory and says what is left to merge", async () => {
		const { calls } = mockApi({
			handoff: () => ({
				cwd: PROJECT,
				projectCwd: PROJECT,
				carried: [],
				apply: { projectRoot: PROJECT, applied: ["a.ts"], conflicts: ["b.ts"], unmerged: [], skipped: [] },
			}),
		});
		const inWorktree = { path: SESSION.path, cwd: WORKTREE };
		const { result } = renderHook(() => useSessionHandoff());

		await act(() => result.current.toProject(inWorktree, PROJECT));
		await act(async () => store.get(confirmDialogAtom)?.onConfirm(false));

		await vi.waitFor(() => expect(lastToast()?.title).toBe("worktreeHandoff.movedToProject"));
		expect(calls).toEqual([`handoff ${SESSION.path} project`, "list"]);
		expect(lastToast()).toMatchObject({ variant: "warning", message: "worktreeHandoff.leftToMerge 1" });
		expect(opened).toEqual([[PROJECT, SESSION.path]]);
	});

	it("leaves a running session where it is", async () => {
		const { calls } = mockApi({ running: [SESSION.path] });
		const { result } = renderHook(() => useSessionHandoff());

		await act(() => result.current.toNewWorktree(SESSION, PROJECT));

		expect(store.get(confirmDialogAtom)).toBeNull();
		expect(lastToast()?.message).toBe("worktreeHandoff.running");
		expect(calls).toEqual([]);
	});
});
