// @vitest-environment jsdom

import { newSessionWorktreePresetAtom } from "@domains/conversation/components/new-session/worktree/worktree-choice-atom";
import { act, cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { confirmDialogAtom } from "@shared/store/atoms";
import { type SessionInfo, sessionsMapAtom } from "@shared/store/project-atoms";
import { createStore, Provider } from "jotai";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ProjectWorktrees, WorktreeDetail } from "@/shared/worktrees-ipc";
import { ProjectWorktreesSection } from "./ProjectWorktreesSection";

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
		return Promise.resolve();
	},
}));

const PROJECT = "/repo";
const MANAGED: WorktreeDetail = {
	path: "/home/.vetta/worktrees/repo/feature-login",
	branch: "feature/login",
	managed: true,
	sessionCwd: "/home/.vetta/worktrees/repo/feature-login",
	changedFiles: 2,
	aheadCommits: 3,
	applied: { at: 1, current: true, unresolved: 0, undoable: false },
};
const EXTERNAL: WorktreeDetail = {
	path: "/elsewhere/hotfix",
	branch: "hotfix",
	managed: false,
	sessionCwd: "/elsewhere/hotfix",
	changedFiles: 0,
	aheadCommits: 0,
	applied: null,
};
const INFO: ProjectWorktrees = {
	toplevel: PROJECT,
	currentBranch: "main",
	branches: ["main", "feature/login", "hotfix"],
	worktrees: [MANAGED, EXTERNAL],
	suggestedBranch: "vetta/a1b2c3",
};

function mockApi(info: ProjectWorktrees | null, removal?: Promise<void>) {
	const done: string[] = [];
	const listeners = new Set<() => void>();
	let details = info ? [MANAGED, EXTERNAL] : [];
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
				listRunning: async () => [],
				listSessions: async () => [],
				onSessionsChanged: () => () => {},
			},
			worktrees: {
				describeProject: async () => info,
				describeSession: async (path: string) => {
					const detail = path === EXTERNAL.path ? EXTERNAL : MANAGED;
					return {
						worktreePath: path,
						branch: detail.branch,
						managed: detail.managed,
						dirty: detail.changedFiles > 0,
						aheadCommits: detail.aheadCommits,
						projectCwd: PROJECT,
						applied: detail.applied,
					};
				},
				describeDetails: async () => (info ? details : null),
				onChanged: (listener: () => void) => {
					listeners.add(listener);
					return () => listeners.delete(listener);
				},
				remove: async (path: string, options?: { force?: boolean; snapshot?: boolean }) => {
					done.push(`remove ${path} force=${options?.force === true}${options?.snapshot ? " snapshot" : ""}`);
					await removal;
					details = details.filter((item) => item.path !== path);
					for (const listener of listeners) listener();
					return { branchDeleted: false, snapshot: options?.snapshot === true };
				},
				create: async (input: { branch?: string; startPoint?: string }) => {
					done.push(`create ${input.branch} from ${input.startPoint}`);
					return { worktreePath: "/home/.vetta/worktrees/repo/new", sessionCwd: "/x", branch: input.branch ?? "" };
				},
				readSetup: async () => null,
			},
			shell: { showItemInFolder: async () => undefined },
		},
	});
	return { done };
}

function renderSection(store = createStore()) {
	store.set(
		sessionsMapAtom,
		new Map([
			[
				PROJECT,
				[
					{ path: "/s/in-worktree.jsonl", cwd: MANAGED.sessionCwd } as SessionInfo,
					{ path: "/s/in-project.jsonl", cwd: PROJECT } as SessionInfo,
				],
			],
		]),
	);
	render(
		<Provider store={store}>
			<ProjectWorktreesSection projectCwd={PROJECT} />
		</Provider>,
	);
	return store;
}

afterEach(cleanup);
beforeEach(() => {
	navigations.length = 0;
	vi.stubGlobal(
		"ResizeObserver",
		class {
			observe(): void {}
			unobserve(): void {}
			disconnect(): void {}
		},
	);
});

describe("the worktrees on a project's page", () => {
	it("does not appear for a project outside Git", async () => {
		mockApi(null);
		renderSection();
		await act(async () => {});
		expect(screen.queryByText("detail.worktrees.title")).toBeNull();
	});

	it("lists each worktree with its state and starts a new session in the one clicked", async () => {
		mockApi(INFO);
		const store = renderSection();

		const row = await screen.findByRole("button", { name: "detail.worktrees.newSession: feature/login" });
		expect(row.textContent).toContain("worktreeCleanup.applied");
		expect(row.textContent).toContain("detail.worktrees.changed 2");
		expect(row.textContent).toContain("detail.worktrees.ahead 3");
		expect(row.textContent).toContain("detail.worktrees.sessions 1");
		expect(screen.getByRole("button", { name: "detail.worktrees.newSession: hotfix" }).textContent).toContain(
			"detail.worktrees.external",
		);

		await userEvent.click(row);

		expect(store.get(newSessionWorktreePresetAtom)).toEqual({
			projectCwd: PROJECT,
			choice: { kind: "existing", path: MANAGED.path, branch: "feature/login" },
		});
		expect(navigations).toEqual([{ to: "/new-session/$cwd", params: { cwd: encodeURIComponent(PROJECT) } }]);
	});

	it("removes a worktree Vetta made, keeping a snapshot and its sessions, saying its changes are safe once applied", async () => {
		const { done } = mockApi(INFO);
		const store = renderSection();
		const menus = await screen.findAllByRole("button", { name: "detail.worktrees.more" });

		await userEvent.click(menus[0]);
		await userEvent.click(await screen.findByText("worktreeCleanup.remove"));
		await vi.waitFor(() => expect(store.get(confirmDialogAtom)).not.toBeNull());
		const dialog = store.get(confirmDialogAtom);
		expect(dialog?.message).toContain("worktreeCleanup.safe");
		expect(dialog?.message).toContain("worktreeCleanup.sessionsKept 1");
		expect(done).toEqual([]);

		await act(async () => dialog?.onConfirm(false));

		await vi.waitFor(() => expect(done).toEqual([`remove ${MANAGED.path} force=true snapshot`]));
		await vi.waitFor(() =>
			expect(screen.queryByRole("button", { name: "detail.worktrees.newSession: feature/login" })).toBeNull(),
		);
	});

	it("removes a clean worktree made elsewhere right away, without asking", async () => {
		const { done } = mockApi(INFO);
		const store = renderSection();
		const menus = await screen.findAllByRole("button", { name: "detail.worktrees.more" });

		await userEvent.click(menus[1]);
		await userEvent.click(await screen.findByText("worktreeCleanup.remove"));

		await vi.waitFor(() => expect(done).toEqual([`remove ${EXTERNAL.path} force=true`]));
		expect(store.get(confirmDialogAtom)).toBeNull();
	});

	it("shows the worktree being removed without holding up the rest of the page", async () => {
		let finish = (): void => {};
		mockApi(
			INFO,
			new Promise<void>((resolve) => {
				finish = resolve;
			}),
		);
		renderSection();
		const menus = await screen.findAllByRole("button", { name: "detail.worktrees.more" });

		await userEvent.click(menus[1]);
		await userEvent.click(await screen.findByText("worktreeCleanup.remove"));

		const removing = await screen.findByText("worktreeCleanup.removing");
		expect(removing.closest("li")?.getAttribute("aria-busy")).toBe("true");
		expect((screen.getByRole("button", { name: "detail.worktrees.newSession: hotfix" }) as HTMLButtonElement).disabled).toBe(true);
		// 其余的 worktree 照常能点。
		expect(
			(screen.getByRole("button", { name: "detail.worktrees.newSession: feature/login" }) as HTMLButtonElement).disabled,
		).toBe(false);

		finish();
		await vi.waitFor(() =>
			expect(screen.queryByRole("button", { name: "detail.worktrees.newSession: hotfix" })).toBeNull(),
		);
	});

	it("creates a worktree right away, on the suggested branch when none is typed", async () => {
		const { done } = mockApi(INFO);
		renderSection();

		await userEvent.click(await screen.findByRole("button", { name: "detail.worktrees.create" }));
		expect(await screen.findByPlaceholderText("vetta/a1b2c3")).toBeDefined();
		await userEvent.click(screen.getByRole("button", { name: "newSession.worktree.confirmNew" }));

		await vi.waitFor(() => expect(done).toEqual(["create vetta/a1b2c3 from main"]));
	});
});
