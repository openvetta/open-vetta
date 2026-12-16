// @vitest-environment jsdom
import { act, cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { projectsAtom, sessionsMapAtom } from "@shared/store/atoms";
import { createStore, Provider } from "jotai";
import { afterEach, describe, expect, it, vi } from "vitest";
import { RemovedWorktreeSessionStage, removedWorktreeSessionAtom } from "./RemovedWorktreeSessionStage";

vi.mock("react-i18next", () => ({
	useTranslation: () => ({ t: (key: string) => key, i18n: { language: "zh" } }),
}));

const PROJECT = "/work/widgets";
const WORKTREE = "/home/.vetta/worktrees/widgets-1/vetta-fix-login";
const SESSION = "/s/fix-login.jsonl";

function mockApi(): { deleted: string[] } {
	const deleted: string[] = [];
	Object.defineProperty(window, "vetta", {
		configurable: true,
		value: {
			config: { get: async () => ({ projects: [], archivedProjects: [] }), onProjectsChanged: () => () => {} },
			session: {
				delete: async (path: string) => {
					deleted.push(path);
				},
				listSessions: async () => [],
				onSessionsChanged: () => () => {},
			},
			im: { onSessionChanged: () => () => {} },
		},
	});
	return { deleted };
}

afterEach(cleanup);

describe("a conversation whose worktree was removed", () => {
	it("says which conversation and worktree, and deletes the conversation in one click", async () => {
		const { deleted } = mockApi();
		const store = createStore();
		store.set(projectsAtom, [{ cwd: PROJECT, name: "Widgets", sessionCount: 1, type: "normal" }]);
		store.set(
			sessionsMapAtom,
			new Map([[PROJECT, [{ id: "a", path: SESSION, cwd: WORKTREE, firstMessage: "fix login", modifiedAt: 1 }]]]),
		);
		render(
			<Provider store={store}>
				<RemovedWorktreeSessionStage />
			</Provider>,
		);
		expect(screen.queryByText("removedWorktree.title")).toBeNull();

		act(() =>
			store.set(removedWorktreeSessionAtom, { sessionPath: SESSION, worktreeCwd: WORKTREE, projectCwd: PROJECT }),
		);

		expect(await screen.findByText("removedWorktree.title")).toBeDefined();
		expect(screen.getByText("fix login")).toBeDefined();
		expect(screen.getByText("Widgets")).toBeDefined();
		expect(screen.getByText("vetta-fix-login")).toBeDefined();

		await userEvent.click(screen.getByRole("button", { name: "removedWorktree.delete" }));

		expect(deleted).toEqual([SESSION]);
		expect(store.get(removedWorktreeSessionAtom)).toBeNull();
		expect(store.get(sessionsMapAtom).get(PROJECT)).toEqual([]);
	});

	it("keeps the conversation when the user chooses to", async () => {
		const { deleted } = mockApi();
		const store = createStore();
		store.set(removedWorktreeSessionAtom, { sessionPath: SESSION, worktreeCwd: WORKTREE, projectCwd: PROJECT });
		render(
			<Provider store={store}>
				<RemovedWorktreeSessionStage />
			</Provider>,
		);

		await userEvent.click(await screen.findByRole("button", { name: "removedWorktree.keep" }));

		expect(deleted).toEqual([]);
		expect(store.get(removedWorktreeSessionAtom)).toBeNull();
	});
});
