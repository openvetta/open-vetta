// @vitest-environment jsdom

import { confirmDialogAtom, defaultConversationCwdAtom, type ScheduledTask } from "@shared/store/atoms";
import { act, cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createInstance } from "i18next";
import { createStore, Provider } from "jotai";
import { I18nextProvider } from "react-i18next";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import automationZh from "../../../../shared/i18n/locales/zh/automation.json";

const state = vi.hoisted(() => ({
	runNowCalls: [] as string[],
	listeners: [] as Array<(event: { type: string; taskId: string }) => void>,
}));

vi.mock("../hooks/useScheduledTasks", () => ({
	useScheduledTasks: () => ({
		createTask: async () => undefined,
		updateTask: async () => undefined,
		toggleTask: async () => undefined,
		runNow: async (id: string) => {
			state.runNowCalls.push(id);
		},
		deleteTask: async () => undefined,
	}),
}));

vi.mock("./SchedulerTaskFields", () => ({
	SchedulerTaskFields: () => <div data-testid="task-fields" />,
}));

vi.mock("./ExecutionHistory", () => ({
	ExecutionHistory: () => <div data-testid="execution-history" />,
}));

import { AutomationDetailPane } from "./AutomationDetailPane";

const i18n = createInstance();
await i18n.init({
	lng: "zh",
	resources: { zh: { automation: automationZh } },
	interpolation: { escapeValue: false },
});

const TASK: ScheduledTask = {
	id: "task-run-1",
	name: "每日巡检",
	prompt: "Run checks",
	schedule: { kind: "interval", everyMinutes: 30, startAt: 1_700_000_000_000 },
	runTarget: { mode: "new-session", projectCwd: "/repo" },
	enabled: true,
	createdAt: 1,
	updatedAt: 1,
	lastRunAt: null,
	lastRunStatus: null,
};

describe("AutomationDetailPane run-now confirmation and loading state", () => {
	beforeEach(() => {
		state.runNowCalls = [];
		state.listeners = [];
		Object.defineProperty(window, "vetta", {
			configurable: true,
			value: {
				scheduler: {
					onTaskEvent: (listener: (event: { type: string; taskId: string }) => void) => {
						state.listeners.push(listener);
						return () => {
							const idx = state.listeners.indexOf(listener);
							if (idx >= 0) state.listeners.splice(idx, 1);
						};
					},
				},
			},
		});
	});

	afterEach(() => {
		cleanup();
	});

	it("opens confirmation before running and switches the button to a disabled spinning loading state", async () => {
		const user = userEvent.setup();
		const store = createStore();
		store.set(defaultConversationCwdAtom, "/default");

		render(
			<Provider store={store}>
				<I18nextProvider i18n={i18n}>
					<AutomationDetailPane pane={{ kind: "task", task: TASK }} onClose={() => {}} onCreated={() => {}} />
				</I18nextProvider>
			</Provider>,
		);

		const runButton = screen.getByRole("button", { name: "立即运行" });
		expect(runButton.hasAttribute("disabled")).toBe(false);

		await user.click(runButton);
		expect(state.runNowCalls).toEqual([]);

		const confirm = store.get(confirmDialogAtom);
		expect(confirm).toMatchObject({
			title: "确认立即运行「每日巡检」",
			message: "将立即执行一次该自动化任务。",
			confirmLabel: "立即运行",
			cancelLabel: "取消",
			variant: "default",
		});

		act(() => {
			confirm?.onConfirm(false);
		});

		expect(state.runNowCalls).toEqual(["task-run-1"]);

		const runningButton = screen.getByRole("button", { name: "正在运行" });
		expect(runningButton.hasAttribute("disabled")).toBe(true);
		expect(runningButton.textContent).toContain("正在运行");
		expect(runningButton.querySelector(".animate-spin")).not.toBeNull();

		act(() => {
			for (const listener of state.listeners) {
				listener({ type: "record.updated", taskId: "task-run-1" });
			}
		});

		const restoredButton = screen.getByRole("button", { name: "立即运行" });
		expect(restoredButton.hasAttribute("disabled")).toBe(false);
		expect(restoredButton.querySelector(".animate-spin")).toBeNull();
	});
});
