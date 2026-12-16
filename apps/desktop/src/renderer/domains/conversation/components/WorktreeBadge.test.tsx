// @vitest-environment jsdom

import { act, cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { confirmDialogAtom } from "@shared/store/atoms";
import { toastsAtom } from "@shared/store/toast-atoms";
import { createStore, getDefaultStore, Provider } from "jotai";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { WorktreeBadge } from "./WorktreeBadge";

vi.mock("react-i18next", () => ({
	useTranslation: () => ({
		t: (key: string, values?: Record<string, unknown>) =>
			values ? `${key} ${Object.values(values).join(" ")}` : key,
	}),
}));

const WORKTREE = "/home/.vetta/worktrees/repo/vetta-abc";

function mockApi(): { described: string[]; applied: string[] } {
	const described: string[] = [];
	const applied: string[] = [];
	Object.defineProperty(window, "vetta", {
		configurable: true,
		value: {
			worktrees: {
				describeSession: async (cwd: string) => {
					described.push(cwd);
					return cwd === WORKTREE ? { worktreePath: WORKTREE, branch: "vetta/abc", managed: true, dirty: true } : null;
				},
				applyToProject: async (path: string) => {
					applied.push(path);
					return { applied: ["a.ts"], conflicts: ["b.ts"], skipped: [] };
				},
			},
			shell: { showItemInFolder: async () => undefined },
		},
	});
	return { described, applied };
}

afterEach(cleanup);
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

describe("the worktree badge in the session header", () => {
	it("stays hidden for a session in the project directory", async () => {
		const { described } = mockApi();
		render(<WorktreeBadge cwd="/repo" />);
		await vi.waitFor(() => expect(described).toEqual(["/repo"]));
		await act(async () => {});
		expect(screen.queryByRole("button")).toBeNull();
	});

	it("applies the worktree to the project directory after confirming, and names the conflicts", async () => {
		const { applied } = mockApi();
		const store = createStore();
		render(
			<Provider store={store}>
				<WorktreeBadge cwd={WORKTREE} />
			</Provider>,
		);
		const trigger = await screen.findByRole("button", { name: "worktreeBadge.title vetta/abc" });
		await userEvent.click(trigger);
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
});
