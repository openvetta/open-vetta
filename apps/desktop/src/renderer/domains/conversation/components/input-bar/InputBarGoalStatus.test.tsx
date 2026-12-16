// @vitest-environment jsdom

import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { InputBarGoalStatus } from "./InputBarGoalStatus";

vi.mock("react-i18next", () => ({
	useTranslation: () => ({
		t: (key: string, values?: Record<string, number>) =>
			values ? `${key}:${Object.values(values).join(":")}` : key,
	}),
}));

beforeAll(() => {
	if (typeof globalThis.ResizeObserver === "undefined") {
		globalThis.ResizeObserver = class ResizeObserver {
			observe() {}
			unobserve() {}
			disconnect() {}
		};
	}
});

afterEach(cleanup);

describe("InputBarGoalStatus", () => {
	it("opens a StageDialogContent with full prompt, stats, copy action, and pause on click", async () => {
		const user = userEvent.setup();
		let copiedText = "";
		Object.defineProperty(navigator, "clipboard", {
			configurable: true,
			value: {
				writeText: async (text: string) => {
					copiedText = text;
				},
			},
		});
		const onPause = vi.fn(async () => true);
		render(
			<InputBarGoalStatus
				goal={{
					state: goal("active", "Checking the remaining tests"),
					busy: false,
					onPause,
					onResume: vi.fn(async () => true),
					onClear: vi.fn(async () => true),
				}}
			/>,
		);

		expect(screen.getByText("Ship goal mode")).toBeTruthy();
		expect(screen.queryByRole("dialog")).toBeNull();
		expect(screen.queryByText("Checking the remaining tests")).toBeNull();

		await user.click(screen.getByRole("button", { name: "goalMode.summary.groupLabel" }));

		const dialog = screen.getByRole("dialog");
		expect(dialog.getAttribute("data-slot")).toBe("dialog-stage");
		expect(screen.getByText("Checking the remaining tests")).toBeTruthy();
		expect(screen.getByText("goalMode.stage.durationValue:12")).toBeTruthy();
		expect(screen.getByText("goalMode.stage.continuationsValue:2")).toBeTruthy();

		await user.click(screen.getByRole("button", { name: "goalMode.actions.copyPrompt" }));
		expect(copiedText).toBe("Ship goal mode");
		expect(screen.getByRole("button", { name: "goalMode.actions.copiedPrompt" })).toBeTruthy();

		await user.click(screen.getByRole("button", { name: "goalMode.actions.pause" }));
		expect(onPause).toHaveBeenCalledOnce();
		expect(screen.queryByRole("button", { name: "goalMode.actions.resume" })).toBeNull();
	});

	it("offers resume and clear in the stage dialog for a blocked goal and closes after clear", async () => {
		const user = userEvent.setup();
		const onResume = vi.fn(async () => true);
		const onClear = vi.fn(async () => true);
		render(
			<InputBarGoalStatus
				goal={{
					state: goal("blocked", "No observable progress"),
					busy: false,
					onPause: vi.fn(async () => true),
					onResume,
					onClear,
				}}
			/>,
		);

		expect(screen.queryByRole("button", { name: "goalMode.actions.resume" })).toBeNull();
		await user.click(screen.getByRole("button", { name: "goalMode.summary.groupLabel" }));
		await user.click(screen.getByRole("button", { name: "goalMode.actions.resume" }));
		expect(onResume).toHaveBeenCalledOnce();

		await user.click(screen.getByRole("button", { name: "goalMode.actions.clear" }));
		expect(onClear).toHaveBeenCalledOnce();
		await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
	});
});

function goal(status: "active" | "blocked", statusDetail: string) {
	return {
		goalId: "goal-1",
		objective: "Ship goal mode",
		status,
		statusDetail,
		tokensUsed: 1_000,
		timeUsedSeconds: 12,
		continuationCount: 2,
		createdAt: "t",
		updatedAt: "t",
	} as const;
}
