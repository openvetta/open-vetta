// @vitest-environment jsdom
import { act, cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { sessionsMapAtom } from "@shared/store/atoms";
import { createStore, Provider } from "jotai";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { SessionWorktree, SettledMerge } from "@/shared/worktrees-ipc";
import { WorktreeWrapUpStage, worktreeWrapUpAtom } from "./WorktreeWrapUpStage";

vi.mock("react-i18next", () => ({
	useTranslation: () => ({
		t: (key: string, values?: Record<string, unknown>) =>
			values ? `${key} ${Object.values(values).join(" ")}` : key,
	}),
}));
vi.mock("@tanstack/react-router", () => ({ useNavigate: () => async () => undefined }));

const PROJECT = "/work/widgets";
const WORKTREE = "/home/.vetta/worktrees/widgets-1/vetta-login";

const fullyApplied: SessionWorktree = {
	worktreePath: WORKTREE,
	branch: "vetta/login",
	managed: true,
	dirty: true,
	aheadCommits: 0,
	projectCwd: PROJECT,
	applied: { at: 1, current: true, unresolved: 0, undoable: false },
};

function mockApi(options: { running?: string[]; settled?: Array<SettledMerge | null> } = {}) {
	const state = fullyApplied;
	const done: string[] = [];
	const settled = [...(options.settled ?? [])];
	const runningListeners = new Set<(payload: { sessionPath: string; running: boolean }) => void>();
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
				onRunningChanged: (listener: (payload: { sessionPath: string; running: boolean }) => void) => {
					runningListeners.add(listener);
					return () => runningListeners.delete(listener);
				},
			},
			worktrees: {
				describeSession: async () => state,
				remove: async (path: string, flags?: { snapshot?: boolean }) => {
					done.push(`remove ${path}${flags?.snapshot ? " snapshot" : ""}`);
					return { branchDeleted: true, snapshot: flags?.snapshot === true && state.managed };
				},
				takeSettledMerge: async () => settled.shift() ?? null,
				onChanged: () => () => {},
			},
		},
	});
	return {
		done,
		finishTurn: () => {
			for (const listener of runningListeners) listener({ sessionPath: "/s/merge.jsonl", running: false });
		},
	};
}

function renderStage() {
	const store = createStore();
	store.set(
		sessionsMapAtom,
		new Map([
			[
				PROJECT,
				[
					{ id: "a", path: "/s/login.jsonl", cwd: WORKTREE, firstMessage: "login", modifiedAt: 1 },
					{ id: "b", path: "/s/api.jsonl", cwd: `${WORKTREE}/api`, firstMessage: "api", modifiedAt: 2 },
					{ id: "c", path: "/s/main.jsonl", cwd: PROJECT, firstMessage: "main", modifiedAt: 3 },
				],
			],
		]),
	);
	render(
		<Provider store={store}>
			<WorktreeWrapUpStage />
		</Provider>,
	);
	return store;
}

beforeEach(() => {
	vi.stubGlobal(
		"ResizeObserver",
		class {
			observe(): void {}
			unobserve(): void {}
			disconnect(): void {}
		},
	);
});
afterEach(cleanup);

describe("wrapping up a worktree", () => {
	it("after a clean apply, removes the worktree in one click and keeps its sessions to restore it", async () => {
		const { done } = mockApi();
		const store = renderStage();

		act(() =>
			store.set(worktreeWrapUpAtom, { worktreePath: WORKTREE, projectCwd: PROJECT, reason: "applied", files: 3 }),
		);

		expect(await screen.findByText("worktreeWrapUp.titleApplied")).toBeDefined();
		expect(screen.getByText("worktreeWrapUp.descriptionApplied 3")).toBeDefined();
		expect(screen.getByText("worktreeWrapUp.sessionCount 2")).toBeDefined();
		expect(screen.getByText("worktreeCleanup.safe")).toBeDefined();

		await userEvent.click(screen.getByRole("button", { name: "worktreeWrapUp.remove" }));

		await vi.waitFor(() => expect(done).toEqual([`remove ${WORKTREE} snapshot`]));
		expect(store.get(worktreeWrapUpAtom)).toBeNull();
		expect(store.get(sessionsMapAtom).get(PROJECT)?.map((session) => session.path)).toEqual([
			"/s/login.jsonl",
			"/s/api.jsonl",
			"/s/main.jsonl",
		]);
	});

	it("waits while a session in the worktree is still running", async () => {
		const { done } = mockApi({ running: ["/s/api.jsonl"] });
		const store = renderStage();

		act(() =>
			store.set(worktreeWrapUpAtom, { worktreePath: WORKTREE, projectCwd: PROJECT, reason: "applied", files: 1 }),
		);

		const button = await screen.findByRole("button", { name: "worktreeWrapUp.remove" });
		expect(button.hasAttribute("disabled")).toBe(true);
		expect(screen.getByRole("status").textContent).toBe("worktreeCleanup.running");
		expect(done).toEqual([]);
	});

	it("opens by itself once an agent turn leaves every file to merge dealt with", async () => {
		const merged: SettledMerge = { worktreePath: WORKTREE, projectCwd: PROJECT, files: 2 };
		const { finishTurn } = mockApi({ settled: [null, merged] });
		const store = renderStage();
		await act(async () => {});
		expect(store.get(worktreeWrapUpAtom)).toBeNull();

		await act(async () => finishTurn());

		expect(await screen.findByText("worktreeWrapUp.titleMerged")).toBeDefined();
		expect(screen.getByText("worktreeWrapUp.descriptionMerged 2")).toBeDefined();

		await userEvent.click(screen.getByRole("button", { name: "worktreeWrapUp.keep" }));
		await vi.waitFor(() => expect(store.get(worktreeWrapUpAtom)).toBeNull());
	});

	it("checks again when the window comes back, for a merge done by hand in an editor", async () => {
		const merged: SettledMerge = { worktreePath: WORKTREE, projectCwd: PROJECT, files: 1 };
		mockApi({ settled: [null, merged] });
		const store = renderStage();
		await act(async () => {});

		act(() => {
			window.dispatchEvent(new Event("focus"));
		});

		await vi.waitFor(() => expect(store.get(worktreeWrapUpAtom)?.reason).toBe("merged"));
	});
});
