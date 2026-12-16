// @vitest-environment jsdom
import { act, cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { openSessionFnRef, projectsAtom, sessionsMapAtom } from "@shared/store/atoms";
import { toastsAtom } from "@shared/store/toast-atoms";
import { createStore, getDefaultStore, Provider } from "jotai";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { WorktreeSetupPlan, WorktreeSnapshotInfo } from "@/shared/worktrees-ipc";
import { RemovedWorktreeSessionStage, removedWorktreeSessionAtom } from "./RemovedWorktreeSessionStage";

vi.mock("react-i18next", () => ({
	useTranslation: () => ({ t: (key: string) => key, i18n: { language: "zh" } }),
}));

const PROJECT = "/work/widgets";
const WORKTREE = "/home/.vetta/worktrees/widgets-1/vetta-fix-login";
const SESSION = "/s/fix-login.jsonl";

function mockApi(
	options: { snapshot?: WorktreeSnapshotInfo | null; setup?: WorktreeSetupPlan | null; failing?: number } = {},
): { deleted: string[]; calls: string[] } {
	const deleted: string[] = [];
	const calls: string[] = [];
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
			worktrees: {
				describeSnapshot: async () => options.snapshot ?? null,
				restoreSnapshot: async (path: string) => {
					calls.push(`restore ${path}`);
					return { worktreePath: path, branch: options.snapshot?.branch ?? null };
				},
				discardSnapshot: async (path: string) => {
					calls.push(`discard ${path}`);
				},
				readSetup: async () => options.setup ?? null,
				copySetupFiles: async () => {
					calls.push("copy");
					return [];
				},
				runSetupCommand: async (_path: string, index: number) => {
					calls.push(`run ${index}`);
					return { exitCode: index === options.failing ? 1 : 0, output: "" };
				},
			},
		},
	});
	return { deleted, calls };
}

const SNAPSHOT: WorktreeSnapshotInfo = { worktreePath: WORKTREE, branch: "vetta/fix-login", at: 1 };

function renderStage(sessions: Array<{ path: string; cwd: string }> = [{ path: SESSION, cwd: WORKTREE }]) {
	const store = createStore();
	store.set(projectsAtom, [{ cwd: PROJECT, name: "Widgets", sessionCount: sessions.length, type: "normal" }]);
	store.set(
		sessionsMapAtom,
		new Map([
			[
				PROJECT,
				sessions.map((session, index) => ({ id: String(index), ...session, firstMessage: "fix login", modifiedAt: 1 })),
			],
		]),
	);
	render(
		<Provider store={store}>
			<RemovedWorktreeSessionStage />
		</Provider>,
	);
	act(() => store.set(removedWorktreeSessionAtom, { sessionPath: SESSION, worktreeCwd: WORKTREE, projectCwd: PROJECT }));
	return store;
}

afterEach(() => {
	cleanup();
	getDefaultStore().set(toastsAtom, []);
});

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

	it("brings the worktree back from its snapshot, sets it up as allowed, and opens the conversation", async () => {
		const { calls, deleted } = mockApi({
			snapshot: SNAPSHOT,
			setup: { copy: [".env"], setup: ["bun install", "bun run build"], hash: "h", approved: true },
		});
		const opened: Array<[string, string | undefined]> = [];
		openSessionFnRef.current = async (cwd, sessionPath) => {
			opened.push([cwd, sessionPath]);
		};
		const store = renderStage();

		expect(await screen.findByText("removedWorktree.descriptionSnapshot")).toBeDefined();
		await userEvent.click(screen.getByRole("button", { name: "removedWorktree.restore" }));

		await vi.waitFor(() => expect(store.get(removedWorktreeSessionAtom)).toBeNull());
		expect(calls).toEqual([`restore ${WORKTREE}`, "copy", "run 0", "run 1"]);
		expect(opened).toEqual([[PROJECT, SESSION]]);
		expect(deleted).toEqual([]);
		expect(getDefaultToasts()).toEqual(["success removedWorktree.restored"]);
		openSessionFnRef.current = null;
	});

	it("does not run setup commands nobody allowed yet, and says so", async () => {
		const { calls } = mockApi({
			snapshot: SNAPSHOT,
			setup: { copy: [], setup: ["bun install"], hash: "h", approved: false },
		});
		openSessionFnRef.current = async () => undefined;
		const store = renderStage();

		await userEvent.click(await screen.findByRole("button", { name: "removedWorktree.restore" }));

		await vi.waitFor(() => expect(store.get(removedWorktreeSessionAtom)).toBeNull());
		expect(calls).toEqual([`restore ${WORKTREE}`]);
		expect(getDefaultToasts()).toEqual(["info removedWorktree.restored"]);
		openSessionFnRef.current = null;
	});

	it("lets the snapshot go with the last conversation that could restore it", async () => {
		const { calls, deleted } = mockApi({ snapshot: SNAPSHOT });
		renderStage();

		await userEvent.click(await screen.findByRole("button", { name: "removedWorktree.delete" }));

		await vi.waitFor(() => expect(calls).toEqual([`discard ${WORKTREE}`]));
		expect(deleted).toEqual([SESSION]);
	});

	it("keeps the snapshot while another conversation ran in the same worktree", async () => {
		const { calls, deleted } = mockApi({ snapshot: SNAPSHOT });
		renderStage([
			{ path: SESSION, cwd: WORKTREE },
			{ path: "/s/other.jsonl", cwd: `${WORKTREE}/api` },
		]);

		await userEvent.click(await screen.findByRole("button", { name: "removedWorktree.delete" }));

		await vi.waitFor(() => expect(deleted).toEqual([SESSION]));
		expect(calls).toEqual([]);
	});
});

function getDefaultToasts(): string[] {
	return getDefaultStore()
		.get(toastsAtom)
		.map((toast) => `${toast.variant} ${toast.title}`);
}
