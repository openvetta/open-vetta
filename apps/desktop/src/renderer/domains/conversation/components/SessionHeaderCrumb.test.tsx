// @vitest-environment jsdom

import { act, cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { activeSessionAtom, confirmDialogAtom, projectsAtom } from "@shared/store/atoms";
import { loadSessionInputDraft, newSessionInputDraftKey } from "@shared/store/session-input-draft";
import { createStore, Provider } from "jotai";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { newSessionWorktreePresetAtom } from "./new-session/worktree/worktree-choice-atom";
import { SessionHeaderCrumb } from "./SessionHeaderCrumb";
import { worktreeWrapUpAtom } from "./WorktreeWrapUpStage";

const navigations: unknown[] = [];
vi.mock("@tanstack/react-router", () => ({
	useNavigate: () => (target: unknown) => navigations.push(target),
}));

vi.mock("react-i18next", () => ({
	useTranslation: () => ({
		t: (key: string, values?: Record<string, unknown>) =>
			values ? `${key} ${Object.values(values).join(" ")}` : key,
	}),
}));

const WORKTREE = "/home/.vetta/worktrees/repo/vetta-abc";
const PROJECT = "/repo/apps/web";

function Header({ cwd }: { readonly cwd: string }): JSX.Element | null {
	return <SessionHeaderCrumb cwd={cwd} />;
}

function mockApi(
	result = { projectRoot: "/repo", applied: ["a.ts"], conflicts: ["b.ts"], unmerged: ["logo.png"], skipped: [] },
): { described: string[]; applied: string[]; rename: (branch: string) => void } {
	const described: string[] = [];
	const applied: string[] = [];
	const listeners = new Set<() => void>();
	let branch = "vetta/abc";
	Object.defineProperty(window, "vetta", {
		configurable: true,
		value: {
			config: { get: async () => ({ projects: [], archivedProjects: [] }), onProjectsChanged: () => () => {} },
			im: { onSessionChanged: () => () => {} },
			session: { listRunning: async () => [], listSessions: async () => [], onSessionsChanged: () => () => {} },
			worktrees: {
				describeSession: async (cwd: string) => {
					described.push(cwd);
					return cwd === WORKTREE
						? {
								worktreePath: WORKTREE,
								branch,
								managed: true,
								dirty: true,
								projectCwd: PROJECT,
								applied: { at: 1, current: true, unresolved: 0, undoable: false },
							}
						: null;
				},
				onChanged: (listener: () => void) => {
					listeners.add(listener);
					return () => listeners.delete(listener);
				},
				applyToProject: async (path: string) => {
					applied.push(path);
					return result;
				},
			},
			ssh: {
				listHosts: async () => [{ id: "host-1", label: "ubuntu", target: "root@10.0.0.2" }],
				onHostsChanged: () => () => {},
			},
			shell: { showItemInFolder: async () => undefined },
		},
	});
	return {
		described,
		applied,
		rename: (next) => {
			branch = next;
			for (const listener of listeners) listener();
		},
	};
}

afterEach(() => {
	cleanup();
	navigations.length = 0;
});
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

describe("the project and worktree crumb before the session title", () => {
	it("names the project for a session in the project directory, and opens the project from it", async () => {
		const { described } = mockApi();
		const store = createStore();
		store.set(projectsAtom, [{ cwd: "/repo", name: "Widgets", sessionCount: 1, type: "normal" }]);
		store.set(activeSessionAtom, { runtimeId: "r1", sessionPath: "/s/a.jsonl", cwd: "/repo" } as never);
		const { container } = render(
			<Provider store={store}>
				<Header cwd="/repo" />
			</Provider>,
		);
		await vi.waitFor(() => expect(described).toEqual(["/repo"]));
		await act(async () => {});
		expect(container.textContent).toBe("Widgets/");

		await userEvent.click(screen.getByRole("button", { name: "Widgets" }));

		expect(navigations).toEqual([{ to: "/project/$cwd", params: { cwd: encodeURIComponent("/repo") } }]);
		await vi.waitFor(() => expect(store.get(activeSessionAtom)).toBeNull());
	});

	it("inside the chat tab, shows the project as plain text and keeps the branch menu", async () => {
		mockApi();
		const { container } = render(<SessionHeaderCrumb cwd={WORKTREE} inTab />);
		await userEvent.click(await screen.findByRole("button", { name: "worktreeBadge.title vetta/abc" }));
		expect(await screen.findByText("worktreeBadge.apply")).toBeDefined();
		expect(container.textContent).toBe("web/vetta/abc/");
		expect(screen.queryByRole("button", { name: "web" })).toBeNull();
	});

	it("inside the chat tab, marks a remote project with an icon named after its host", async () => {
		mockApi();
		const { container, rerender } = render(<SessionHeaderCrumb cwd="ssh://host-1/srv/app" inTab />);
		const icon = await screen.findByRole("img", { name: "ubuntu" });
		expect(icon.previousElementSibling?.textContent).toBe("app");
		expect(container.textContent).toBe("app/");

		await userEvent.hover(icon);
		expect(await screen.findByText("root@10.0.0.2")).toBeDefined();
		expect(screen.getByText("/srv/app")).toBeDefined();
		await userEvent.unhover(icon);

		rerender(<SessionHeaderCrumb cwd="/repo" inTab />);
		expect(screen.queryByRole("img")).toBeNull();
	});

	it("inside the chat tab, leaves out the default project so it does not read Chat / Chat", async () => {
		const { described } = mockApi();
		const store = createStore();
		store.set(projectsAtom, [{ cwd: "/chat", name: "对话", sessionCount: 1, type: "normal", isDefault: true }]);
		const { container } = render(
			<Provider store={store}>
				<SessionHeaderCrumb cwd="/chat" inTab />
			</Provider>,
		);
		await vi.waitFor(() => expect(described).toEqual(["/chat"]));
		await act(async () => {});
		expect(container.textContent).toBe("");
	});

	it("inside the chat tab, shows neither project nor branch on a narrow window", async () => {
		const { described } = mockApi();
		vi.stubGlobal("innerWidth", 500);
		const { container } = render(<SessionHeaderCrumb cwd={WORKTREE} inTab />);
		await vi.waitFor(() => expect(described).toEqual([WORKTREE]));
		await act(async () => {});
		expect(container.textContent).toBe("");
		vi.unstubAllGlobals();
	});

	it("leaves the project out on a narrow window, and keeps only the branch icon", async () => {
		mockApi();
		const width = window.innerWidth;
		Object.defineProperty(window, "innerWidth", { configurable: true, value: 500 });
		try {
			const { container } = render(<Header cwd={WORKTREE} />);
			const trigger = await screen.findByRole("button", { name: "worktreeBadge.title vetta/abc" });
			expect(container.textContent).toBe("/");
			expect(trigger.textContent).toBe("");
		} finally {
			Object.defineProperty(window, "innerWidth", { configurable: true, value: width });
		}
	});

	it("shows nothing on a narrow window for a session in the project directory", async () => {
		const { described } = mockApi();
		const width = window.innerWidth;
		Object.defineProperty(window, "innerWidth", { configurable: true, value: 500 });
		try {
			const { container } = render(<Header cwd="/repo" />);
			await vi.waitFor(() => expect(described).toEqual(["/repo"]));
			await act(async () => {});
			expect(container.textContent).toBe("");
		} finally {
			Object.defineProperty(window, "innerWidth", { configurable: true, value: width });
		}
	});

	it("names the worktree in the branch menu", async () => {
		mockApi();
		render(<Header cwd={WORKTREE} />);
		await userEvent.click(await screen.findByRole("button", { name: "worktreeBadge.title vetta/abc" }));

		expect(await screen.findByText("vetta-abc")).toBeDefined();
		expect(screen.getByTitle(WORKTREE).textContent).toBe(WORKTREE);
	});

	it("tells in the branch menu that the worktree is all applied, and removes it from there", async () => {
		mockApi();
		const store = createStore();
		render(
			<Provider store={store}>
				<Header cwd={WORKTREE} />
			</Provider>,
		);
		await userEvent.click(await screen.findByRole("button", { name: "worktreeBadge.title vetta/abc" }));

		expect(await screen.findByText("worktreeCleanup.applied")).toBeDefined();
		await userEvent.click(screen.getByText("worktreeCleanup.remove"));

		await vi.waitFor(() => expect(store.get(confirmDialogAtom)?.title).toBe("worktreeCleanup.title vetta/abc"));
		expect(store.get(confirmDialogAtom)?.message).toContain("worktreeCleanup.safe");
	});

	it("puts the branch between the project and the title for a worktree session", async () => {
		mockApi();
		const { container } = render(<Header cwd={WORKTREE} />);
		await screen.findByRole("button", { name: "worktreeBadge.title vetta/abc" });
		expect(container.textContent).toBe("web/vetta/abc/");
	});

	it("wraps up after a clean apply without asking anything more", async () => {
		const { applied } = mockApi({ projectRoot: "/repo", applied: ["a.ts"], conflicts: [], unmerged: [], skipped: [] });
		const store = createStore();
		render(
			<Provider store={store}>
				<Header cwd={WORKTREE} />
			</Provider>,
		);
		await userEvent.click(await screen.findByRole("button", { name: "worktreeBadge.title vetta/abc" }));
		await userEvent.click(await screen.findByText("worktreeBadge.apply"));
		await act(async () => store.get(confirmDialogAtom)?.onConfirm(false));

		expect(applied).toEqual([WORKTREE]);
		await vi.waitFor(() =>
			expect(store.get(worktreeWrapUpAtom)).toMatchObject({ worktreePath: WORKTREE, reason: "applied", files: 1 }),
		);
		// 没有冲突就不再弹第二个对话框。
		expect(store.get(confirmDialogAtom)?.title).toBe("worktreeBadge.applyConfirmTitle");
	});

	it("offers to hand the files both sides changed to an agent in the project directory", async () => {
		const { applied } = mockApi();
		const store = createStore();
		render(
			<Provider store={store}>
				<Header cwd={WORKTREE} />
			</Provider>,
		);
		await userEvent.click(await screen.findByRole("button", { name: "worktreeBadge.title vetta/abc" }));
		await userEvent.click(await screen.findByText("worktreeBadge.apply"));
		const apply = store.get(confirmDialogAtom);
		expect(apply?.title).toBe("worktreeBadge.applyConfirmTitle");
		expect(applied).toEqual([]);
		await act(async () => apply?.onConfirm(false));
		expect(applied).toEqual([WORKTREE]);

		const conflicts = await vi.waitFor(() => {
			const dialog = store.get(confirmDialogAtom);
			expect(dialog?.title).toBe("worktreeBadge.conflictsTitle 2");
			return dialog;
		});
		expect(conflicts?.message).toContain("b.ts\nlogo.png");
		expect(conflicts?.confirmLabel).toBe("worktreeBadge.resolveWithAgent");
		expect(navigations).toEqual([]);

		await act(async () => conflicts?.onConfirm(false));

		expect(navigations).toEqual([{ to: "/new-session/$cwd", params: { cwd: encodeURIComponent(PROJECT) } }]);
		expect(store.get(newSessionWorktreePresetAtom)).toEqual({
			projectCwd: PROJECT,
			choice: { kind: "project" },
		});
		const draft = loadSessionInputDraft(newSessionInputDraftKey(PROJECT)).text;
		expect(draft).toContain("worktreeBadge.agentPrompt.conflicts - /repo/b.ts");
		expect(draft).toContain(`worktreeBadge.agentPrompt.unmerged ${WORKTREE} - /repo/logo.png`);
	});

	it("shows the name AI gave the branch once the first message renamed it", async () => {
		const { rename } = mockApi();
		render(<Header cwd={WORKTREE} />);
		await screen.findByRole("button", { name: "worktreeBadge.title vetta/abc" });

		await act(async () => rename("vetta/fix-login-timeout"));

		expect(await screen.findByRole("button", { name: "worktreeBadge.title vetta/fix-login-timeout" })).toBeDefined();
	});
});
