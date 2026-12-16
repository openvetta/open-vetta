// @vitest-environment jsdom
import { act, renderHook, waitFor } from "@testing-library/react";
import { toastsAtom } from "@shared/store/toast-atoms";
import { getDefaultStore } from "jotai";
import { afterEach, describe, expect, it, vi } from "vitest";
import { useWorktreeCleanupSettingsModel } from "./useWorktreeCleanupSettingsModel";

vi.mock("react-i18next", () => ({
	useTranslation: () => ({
		t: (key: string, values?: Record<string, unknown>) => (values ? `${key} ${Object.values(values).join(" ")}` : key),
	}),
}));

function mockConfig(stored: unknown, fail = false): { written: unknown[] } {
	const written: unknown[] = [];
	Object.defineProperty(window, "vetta", {
		configurable: true,
		value: {
			config: {
				get: async () => ({ worktreeCleanup: stored }),
				set: async (patch: { worktreeCleanup?: unknown }) => {
					if (fail) throw new Error("disk full");
					written.push(patch.worktreeCleanup);
				},
			},
		},
	});
	return { written };
}

afterEach(() => getDefaultStore().set(toastsAtom, []));

describe("the automatic worktree cleanup setting", () => {
	it("starts off, shows what is stored, and saves each change", async () => {
		const { written } = mockConfig({ maxKept: 10, idleDays: null });
		const { result } = renderHook(() => useWorktreeCleanupSettingsModel());

		await waitFor(() => expect(result.current.settings[0]?.value).toBe("10"));
		const [maxKept, idleDays] = result.current.settings;
		expect(idleDays?.value).toBe("off");
		expect(maxKept?.options.map((option) => option.value)).toEqual(["off", "3", "5", "10", "20"]);
		expect(idleDays?.options[0]?.label).toBe("storage.worktreeCleanup.never");

		act(() => result.current.settings[1]?.onChange("7"));
		await waitFor(() => expect(written).toEqual([{ maxKept: 10, idleDays: 7 }]));
		expect(result.current.settings[1]?.value).toBe("7");

		act(() => result.current.settings[0]?.onChange("off"));
		await waitFor(() => expect(written.at(-1)).toEqual({ maxKept: null, idleDays: 7 }));
	});

	it("lists a value set by hand outside the choices instead of showing nothing", async () => {
		mockConfig({ maxKept: 42, idleDays: 1 });
		const { result } = renderHook(() => useWorktreeCleanupSettingsModel());

		await waitFor(() => expect(result.current.settings[0]?.value).toBe("42"));
		expect(result.current.settings[0]?.options.map((option) => option.value)).toContain("42");
		expect(result.current.settings[1]?.options.map((option) => option.value)).toEqual(["off", "1", "3", "7", "14", "30"]);
	});

	it("goes back to what was stored when saving fails, and says so", async () => {
		mockConfig(undefined, true);
		const { result } = renderHook(() => useWorktreeCleanupSettingsModel());
		await waitFor(() => expect(result.current.settings[0]?.value).toBe("off"));

		act(() => result.current.settings[0]?.onChange("5"));

		await waitFor(() => expect(result.current.settings[0]?.value).toBe("off"));
		expect(getDefaultStore().get(toastsAtom).at(-1)?.title).toBe("storage.worktreeCleanup.saveFailed");
	});
});
