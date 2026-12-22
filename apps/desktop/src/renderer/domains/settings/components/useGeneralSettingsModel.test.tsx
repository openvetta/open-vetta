// @vitest-environment jsdom
import { activeSessionAtom, defaultExecutionModeAtom, sessionExecutionModeAtom } from "@shared/store/atoms";
import { act, renderHook, waitFor } from "@testing-library/react";
import { getDefaultStore } from "jotai";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@domains/setup-wizard", () => ({ openSetupWizard: () => undefined }));
vi.mock("react-i18next", () => {
	const t = (key: string) => key;
	return { useTranslation: () => ({ t }) };
});
vi.mock("./recordSettingsUsage", () => ({ recordSettingsUsage: () => undefined }));

import { DEFAULT_NOTIFICATION_PREFERENCES } from "@/shared/notification-preferences";
import { useGeneralSettingsModel } from "./useGeneralSettingsModel";

const store = getDefaultStore();

describe("useGeneralSettingsModel default execution mode", () => {
	let savedMode: string;

	beforeEach(() => {
		localStorage.clear();
		savedMode = "sandbox";
		(window as unknown as { vetta: unknown }).vetta = {
			config: {
				get: async () => ({
					defaultExecutionMode: savedMode,
					notificationPreferences: DEFAULT_NOTIFICATION_PREFERENCES,
					sandbox: { status: "available" },
				}),
				set: async (patch: { defaultExecutionMode: string }) => {
					savedMode = patch.defaultExecutionMode;
				},
			},
		};
		store.set(activeSessionAtom, null);
		store.set(defaultExecutionModeAtom, "full-access");
	});

	it("shows and changes the default without touching the mode shown for the open session", async () => {
		store.set(activeSessionAtom, { cwd: "/work/app", sessionPath: "/sessions/old.jsonl", runtimeId: "runtime-1" });
		const { result } = renderHook(() => useGeneralSettingsModel());
		await waitFor(() => expect(result.current.executionMode).toBe("sandbox"));
		expect(store.get(sessionExecutionModeAtom)).toBe("full-access");

		await act(() => result.current.actions.changeExecutionMode("full-access"));
		await act(() => result.current.actions.changeExecutionMode("sandbox"));
		expect(savedMode).toBe("sandbox");
		expect(result.current.executionMode).toBe("sandbox");
		expect(store.get(sessionExecutionModeAtom)).toBe("full-access");
	});

	it("applies the default to the next session when none is open", async () => {
		const { result } = renderHook(() => useGeneralSettingsModel());
		await waitFor(() => expect(result.current.executionMode).toBe("sandbox"));
		expect(store.get(sessionExecutionModeAtom)).toBe("sandbox");
	});
});
