// @vitest-environment jsdom

import type { TaskExecutionRecord } from "@shared/store/atoms";
import { renderHook, waitFor } from "@testing-library/react";
import { createStore, Provider } from "jotai";
import { createInstance } from "i18next";
import type { ReactNode } from "react";
import { I18nextProvider } from "react-i18next";
import { beforeEach, describe, expect, it, vi } from "vitest";
import automationZh from "../../../../shared/i18n/locales/zh/automation.json";
import { useExecutionHistoryModel } from "./useExecutionHistoryModel";

const i18n = createInstance();
await i18n.init({
	lng: "zh",
	resources: { zh: { automation: automationZh } },
	interpolation: { escapeValue: false },
});

function record(patch: Partial<TaskExecutionRecord>): TaskExecutionRecord {
	return {
		id: "record-1",
		taskId: "task-1",
		startedAt: 1,
		completedAt: 2,
		status: "skipped",
		prompt: "Run",
		responsePreview: "",
		...patch,
	};
}

function wrapperFor(store: ReturnType<typeof createStore>) {
	return function TestProvider({ children }: { children: ReactNode }): JSX.Element {
		return (
			<Provider store={store}>
				<I18nextProvider i18n={i18n}>{children}</I18nextProvider>
			</Provider>
		);
	};
}

beforeEach(() => {
	Object.defineProperty(window, "vetta", {
		configurable: true,
		value: {
			scheduler: {
				getRecords: vi.fn(async () => [
					record({
						id: "skip",
						status: "skipped",
						reason: "precheck-failed",
						precheckOutput: "  no open issues\nline 2  ",
					}),
					record({
						id: "timeout",
						status: "failed",
						error: "运行条件命令超时（30 秒）",
						precheckOutput: "partial output",
					}),
				]),
				onTaskEvent: vi.fn(() => () => {}),
			},
		},
	});
});

describe("useExecutionHistoryModel precheck preview", () => {
	it("shows the skip reason with the precheck output summary", async () => {
		const { result } = renderHook(() => useExecutionHistoryModel("task-1"), {
			wrapper: wrapperFor(createStore()),
		});

		await waitFor(() => expect(result.current.isLoading).toBe(false));
		expect(result.current.records.find((item) => item.id === "skip")?.preview).toBe(
			"未满足运行条件 · no open issues line 2",
		);
	});

	it("shows both the timeout error and the precheck output summary", async () => {
		const { result } = renderHook(() => useExecutionHistoryModel("task-1"), {
			wrapper: wrapperFor(createStore()),
		});

		await waitFor(() => expect(result.current.isLoading).toBe(false));
		expect(result.current.records.find((item) => item.id === "timeout")).toMatchObject({
			error: "运行条件命令超时（30 秒）",
			preview: "运行条件命令超时（30 秒） · partial output",
		});
	});
});
