// @vitest-environment jsdom

import { act, cleanup, renderHook } from "@testing-library/react";
import { createStore, Provider } from "jotai";
import type { ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { useNewSessionWorktree } from "./useNewSessionWorktree";
import { newSessionWorktreePresetAtom } from "./worktree-choice-atom";
import { PROJECT_DIRECTORY } from "./worktree-launch";
import { readProjectWorktreePreference, writeProjectWorktreePreference } from "./worktree-preference";

vi.mock("react-i18next", () => ({
	useTranslation: () => ({ t: (key: string) => key }),
}));

afterEach(() => {
	cleanup();
	localStorage.clear();
});

function wrapperFor(store: ReturnType<typeof createStore>) {
	return function Wrapper({ children }: { readonly children: ReactNode }): JSX.Element {
		return <Provider store={store}>{children}</Provider>;
	};
}

describe("useNewSessionWorktree defaults and presets", () => {
	it("defaults to off on first visit and restores each project's saved worktree switch state", () => {
		writeProjectWorktreePreference("/repo-on", true);
		const store = createStore();
		const { result, rerender } = renderHook(({ cwd }) => useNewSessionWorktree(cwd), {
			initialProps: { cwd: "/repo-first" as string | null },
			wrapper: wrapperFor(store),
		});

		expect(result.current.choice).toEqual(PROJECT_DIRECTORY);

		rerender({ cwd: "/repo-on" });
		expect(result.current.choice).toEqual({ kind: "new", branch: null, startPoint: "HEAD" });

		rerender({ cwd: "/repo-first" });
		expect(result.current.choice).toEqual(PROJECT_DIRECTORY);
	});

	it("lets a one-time preset override the saved default without overwriting localStorage", async () => {
		writeProjectWorktreePreference("/repo-on", true);
		const store = createStore();
		store.set(newSessionWorktreePresetAtom, {
			projectCwd: "/repo-on",
			choice: PROJECT_DIRECTORY,
		});

		const { result } = renderHook(() => useNewSessionWorktree("/repo-on"), {
			wrapper: wrapperFor(store),
		});

		expect(result.current.choice).toEqual(PROJECT_DIRECTORY);
		await act(async () => {});
		expect(store.get(newSessionWorktreePresetAtom)).toBeNull();
		expect(readProjectWorktreePreference("/repo-on")).toBe(true);
	});
});
