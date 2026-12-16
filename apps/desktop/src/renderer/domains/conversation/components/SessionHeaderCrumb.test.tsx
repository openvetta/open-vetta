// @vitest-environment jsdom

import { act, cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { confirmDialogAtom, projectsAtom, rememberWorktreeSessionProject } from "@shared/store/atoms";
import { toastsAtom } from "@shared/store/toast-atoms";
import { createStore, getDefaultStore, Provider } from "jotai";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SessionHeaderCrumb } from "./SessionHeaderCrumb";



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
	result = { applied: ["a.ts"], conflicts: ["b.ts"], skipped: [] },
): { described: string[]; applied: string[]; rename: (branch: string) => void } {
	const described: string[] = [];
	const applied: string[] = [];
	const listeners = new Set<() => void>();
	let branch = "vetta/abc";
	Object.defineProperty(window, "vetta", {
		configurable: true,
		value: {
			worktrees: {
				describeSession: async (cwd: string) => {
					described.push(cwd);
					return cwd === WORKTREE
						? { worktreePath: WORKTREE, branch, managed: true, dirty: true }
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
	it("names only the project for a session in the project directory", async () => {
		const { described } = mockApi();
		const store = createStore();
		store.set(projectsAtom, [{ cwd: "/repo", name: "Widgets", sessionCount: 1, type: "normal" }]);
		const { container } = render(
			<Provider store={store}>
				<Header cwd="/repo" />
			</Provider>,
		);
		await vi.waitFor(() => expect(described).toEqual(["/repo"]));
		await act(async () => {});
		expect(container.textContent).toBe("Widgets/");
		expect(screen.queryByRole("button")).toBeNull();
	});

	it("puts the branch between the project and the title for a worktree session", async () => {
		mockApi();
		rememberWorktreeSessionProject(WORKTREE, PROJECT);
		const { container } = render(<Header cwd={WORKTREE} />);
		await screen.findByRole("button", { name: "worktreeBadge.title vetta/abc" });
		expect(container.textContent).toBe("web/vetta/abc/");
	});

	it("applies the worktree to the project directory after confirming, and names the conflicts", async () => {
		const { applied } = mockApi();
		const store = createStore();
		render(
			<Provider store={store}>
				<Header cwd={WORKTREE} />
			</Provider>,
		);
		await userEvent.click(await screen.findByRole("button", { name: "worktreeBadge.title vetta/abc" }));
		await userEvent.click(await screen.findByText("worktreeBadge.apply"));

		const dialog = store.get(confirmDialogAtom);
		expect(dialog?.title).toBe("worktreeBadge.applyConfirmTitle");
		expect(applied).toEqual([]);
		await act(async () => dialog?.onConfirm(false));

		expect(applied).toEqual([WORKTREE]);
		await vi.waitFor(() =>
			expect(getDefaultStore().get(toastsAtom).at(-1)).toMatchObject({ variant: "warning", message: "b.ts" }),
		);
	});

	it("shows the name AI gave the branch once the first message renamed it", async () => {
		const { rename } = mockApi();
		render(<Header cwd={WORKTREE} />);
		await screen.findByRole("button", { name: "worktreeBadge.title vetta/abc" });

		await act(async () => rename("vetta/fix-login-timeout"));

		expect(await screen.findByRole("button", { name: "worktreeBadge.title vetta/fix-login-timeout" })).toBeDefined();
	});
});
