// @vitest-environment jsdom

import { type ScheduledTask, scheduledTasksAtom } from "@shared/store/atoms";
import { act, cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createInstance } from "i18next";
import { createStore, Provider } from "jotai";
import type { ReactNode } from "react";
import { I18nextProvider } from "react-i18next";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import commonZh from "../../../../shared/i18n/locales/zh/common.json";
import type { ActiveActionApproval } from "../useActionApproval";

const mocks = vi.hoisted(() => ({
	approvalId: "approval-1",
	taskId: "task-1",
	patchName: "Updated Name",
	patchPrompt: "Updated Prompt",
	countdownText: "59s",
	approvedInputs: [] as unknown[],
	rejectedCount: 0,
	getTasksCalls: 0,
	getTasksResult: [] as ScheduledTask[],
	renderCount: 0,
}));

vi.mock("../useActionApproval", () => ({
	useActionApproval: (): ActiveActionApproval => ({
		// Intentionally return a fresh object reference every render (matches real useActionApproval)
		request: {
			approvalId: mocks.approvalId,
			actionId: "scheduler.task",
			title: "Update scheduled task",
			permission: "scheduler.write",
			summary: "Update scheduled task",
			approvalPresentation: "scheduler.update",
			expiresAt: Date.now() + 60_000,
			input: {
				operation: "update",
				taskId: mocks.taskId,
				data: {
					name: mocks.patchName,
					prompt: mocks.patchPrompt,
				},
			},
		},
		responding: false,
		error: null,
		countdown: {
			remainingSeconds: 59,
			formatted: mocks.countdownText,
			isTimedOut: false,
		},
		approve: (input) => {
			mocks.approvedInputs.push(input);
		},
		reject: () => {
			mocks.rejectedCount += 1;
		},
	}),
}));

vi.mock("@domains/scheduler/hooks/useAutomationDraftDefaults", () => ({
	// Intentionally return a fresh object reference every render
	useAutomationDraftDefaults: () => ({
		conversationCwd: "/default",
		template: "{{name}}",
		now: Date.now(),
	}),
}));

import { useSchedulerUpdateApprovalModel } from "./useSchedulerUpdateApprovalModel";

const i18n = createInstance();
await i18n.init({
	lng: "zh",
	resources: { zh: { common: commonZh } },
	interpolation: { escapeValue: false },
});

const BASE_TASK: ScheduledTask = {
	id: "task-1",
	name: "Original Name",
	prompt: "Original Prompt",
	schedule: { kind: "interval", everyMinutes: 15, startAt: 1_700_000_000_000 },
	runTarget: { mode: "new-session", projectCwd: "/repo" },
	enabled: true,
	createdAt: 1,
	updatedAt: 1,
	lastRunAt: null,
	lastRunStatus: null,
};

function TestHarness(): JSX.Element | null {
	mocks.renderCount += 1;
	const model = useSchedulerUpdateApprovalModel();
	if (!model) return null;
	return (
		<div>
			<div data-testid="phase">{model.phase}</div>
			<div data-testid="task-name">{model.drawer.value?.name ?? ""}</div>
			{model.drawer.onChange && model.drawer.value ? (
				<button
					type="button"
					onClick={() => {
						if (model.drawer.value) {
							model.drawer.onChange?.({ ...model.drawer.value, name: "User Edited Name" });
						}
					}}
				>
					编辑名称
				</button>
			) : null}
			{model.drawer.onSubmit ? (
				<button type="button" onClick={model.drawer.onSubmit}>
					确认更新
				</button>
			) : null}
		</div>
	);
}

function renderWithStore(store: ReturnType<typeof createStore>, ui: ReactNode) {
	return render(
		<Provider store={store}>
			<I18nextProvider i18n={i18n}>{ui}</I18nextProvider>
		</Provider>,
	);
}

describe("useSchedulerUpdateApprovalModel", () => {
	beforeEach(() => {
		mocks.approvalId = "approval-1";
		mocks.taskId = "task-1";
		mocks.patchName = "Updated Name";
		mocks.patchPrompt = "Updated Prompt";
		mocks.countdownText = "59s";
		mocks.approvedInputs = [];
		mocks.rejectedCount = 0;
		mocks.getTasksCalls = 0;
		mocks.getTasksResult = [BASE_TASK];
		mocks.renderCount = 0;

		Object.defineProperty(window, "vetta", {
			configurable: true,
			value: {
				scheduler: {
					getTasks: async () => {
						mocks.getTasksCalls += 1;
						return mocks.getTasksResult;
					},
				},
			},
		});
	});

	afterEach(() => {
		cleanup();
	});

	it("stays stable without render loops when approval, cachedTask, and defaults return fresh references", async () => {
		const user = userEvent.setup();
		const store = createStore();
		store.set(scheduledTasksAtom, [BASE_TASK]);

		const view = renderWithStore(store, <TestHarness />);

		await waitFor(() => expect(screen.getByTestId("phase").textContent).toBe("ready"));
		expect(screen.getByTestId("task-name").textContent).toBe("Updated Name");
		expect(mocks.renderCount).toBeLessThan(10);

		// User edits the form
		await user.click(screen.getByRole("button", { name: "编辑名称" }));
		expect(screen.getByTestId("task-name").textContent).toBe("User Edited Name");

		// Simulate countdown tick + atom refresh producing new cachedTask reference
		mocks.countdownText = "58s";
		act(() => {
			store.set(scheduledTasksAtom, [{ ...BASE_TASK }]);
		});
		view.rerender(
			<Provider store={store}>
				<I18nextProvider i18n={i18n}>
					<TestHarness />
				</I18nextProvider>
			</Provider>,
		);

		expect(screen.getByTestId("phase").textContent).toBe("ready");
		expect(screen.getByTestId("task-name").textContent).toBe("User Edited Name");
		expect(mocks.renderCount).toBeLessThan(15);

		// Confirm submit uses the user-edited value
		await user.click(screen.getByRole("button", { name: "确认更新" }));
		expect(mocks.approvedInputs).toHaveLength(1);
		expect(mocks.approvedInputs[0]).toMatchObject({
			operation: "update",
			taskId: "task-1",
			data: { name: "User Edited Name", prompt: "Updated Prompt" },
		});
	});

	it("fetches tasks only once when cache misses even across countdown rerenders, and reinitializes on new approvalId", async () => {
		const store = createStore();
		store.set(scheduledTasksAtom, []);

		const view = renderWithStore(store, <TestHarness />);

		await waitFor(() => expect(screen.getByTestId("phase").textContent).toBe("ready"));
		expect(mocks.getTasksCalls).toBe(1);
		expect(screen.getByTestId("task-name").textContent).toBe("Updated Name");

		// Countdown tick must not re-fetch or reset state
		mocks.countdownText = "57s";
		view.rerender(
			<Provider store={store}>
				<I18nextProvider i18n={i18n}>
					<TestHarness />
				</I18nextProvider>
			</Provider>,
		);
		expect(mocks.getTasksCalls).toBe(1);
		expect(screen.getByTestId("phase").textContent).toBe("ready");

		// New approvalId reinitializes form data
		mocks.approvalId = "approval-2";
		mocks.patchName = "Second Approval Name";
		view.rerender(
			<Provider store={store}>
				<I18nextProvider i18n={i18n}>
					<TestHarness />
				</I18nextProvider>
			</Provider>,
		);
		await waitFor(() => expect(screen.getByTestId("task-name").textContent).toBe("Second Approval Name"));
		expect(mocks.getTasksCalls).toBe(2);
	});
});
