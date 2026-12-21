// @vitest-environment jsdom
import { act, renderHook, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const wizardState = vi.hoisted(() => ({ completed: true }));

vi.mock("@domains/setup-wizard", () => ({
	isSetupWizardCompleted: () => wizardState.completed,
}));
vi.mock("react-i18next", () => ({
	useTranslation: () => ({ t: (key: string) => key }),
}));

import { useExecutionModeMigrationModel } from "./useExecutionModeMigrationModel";

describe("useExecutionModeMigrationModel", () => {
	beforeEach(() => {
		wizardState.completed = true;
		localStorage.clear();
	});

	it("opens for legacy-unconfirmed configs and switches to sandbox on confirm", async () => {
		let saved: unknown;
		const set = vi.fn(async (patch: unknown) => {
			saved = patch;
		});
		(window as unknown as { vetta: unknown }).vetta = {
			config: {
				get: vi.fn(async () => ({
					defaultExecutionMode: "full-access",
					executionModeDefaultSource: "legacy-unconfirmed",
					sandbox: { status: "available" },
				})),
				set,
			},
		};

		const { result } = renderHook(() => useExecutionModeMigrationModel());
		await waitFor(() => expect(result.current.open).toBe(true));
		expect(result.current.sandboxUnavailableReason).toBeNull();

		await act(async () => {
			await result.current.onChooseSandbox();
		});
		expect(saved).toEqual({ defaultExecutionMode: "sandbox" });
		expect(localStorage.getItem("vetta-session-execution-mode")).toBe("sandbox");
		expect(result.current.open).toBe(false);
	});

	it("surfaces unavailable sandbox reason when sandbox backend is unavailable", async () => {
		(window as unknown as { vetta: unknown }).vetta = {
			config: {
				get: vi.fn(async () => ({
					defaultExecutionMode: "full-access",
					executionModeDefaultSource: "legacy-unconfirmed",
					sandbox: { status: "unavailable", reason: "binary_not_found" },
				})),
				set: vi.fn(async () => undefined),
			},
		};

		const { result } = renderHook(() => useExecutionModeMigrationModel());
		await waitFor(() => expect(result.current.open).toBe(true));
		expect(result.current.sandboxUnavailableReason).toBe("chat:sandboxReason.binary_not_found");
	});

	it("stays closed when executionModeDefaultSource is user or factory", async () => {
		(window as unknown as { vetta: unknown }).vetta = {
			config: {
				get: vi.fn(async () => ({
					defaultExecutionMode: "full-access",
					executionModeDefaultSource: "user",
				})),
				set: vi.fn(async () => undefined),
			},
		};

		const { result } = renderHook(() => useExecutionModeMigrationModel());
		await waitFor(() => expect(result.current.open).toBe(false));
	});
});
