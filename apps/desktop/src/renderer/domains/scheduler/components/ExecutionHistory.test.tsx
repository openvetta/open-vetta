// @vitest-environment jsdom

import type { TaskExecutionRecord } from "@shared/store/atoms";
import { openSessionFnRef } from "@shared/store/atoms";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createInstance } from "i18next";
import { createStore, Provider } from "jotai";
import { I18nextProvider } from "react-i18next";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import automationZh from "../../../../shared/i18n/locales/zh/automation.json";
import { ExecutionHistory } from "./ExecutionHistory";

const i18n = createInstance();
await i18n.init({
	lng: "zh",
	resources: { zh: { automation: automationZh } },
	interpolation: { escapeValue: false },
});

const LONG_PRECHECK_OUTPUT = `${"line-prefix ".repeat(45)}\nFINAL_UNTRUNCATED_MARKER_LINE`;

const RECORDS: TaskExecutionRecord[] = [
	{
		id: "skip-1",
		taskId: "task-1",
		startedAt: 1_700_000_000_000,
		completedAt: 1_700_000_001_200,
		durationMs: 1200,
		status: "skipped",
		reason: "precheck-failed",
		prompt: "Run checks",
		responsePreview: "",
		precheckOutput: LONG_PRECHECK_OUTPUT,
	},
	{
		id: "success-1",
		taskId: "task-1",
		sessionId: "sess-1",
		sessionPath: "/sessions/sess-1.jsonl",
		cwd: "/workspace/repo",
		startedAt: 1_700_000_060_000,
		completedAt: 1_700_000_063_000,
		durationMs: 3000,
		status: "success",
		prompt: "Run checks",
		responsePreview: "Completed cleanly",
	},
];

describe("ExecutionHistory", () => {
	beforeEach(() => {
		vi.clearAllMocks();
		Object.defineProperty(window, "vetta", {
			configurable: true,
			value: {
				scheduler: {
					getRecords: vi.fn(async () => RECORDS),
					onTaskEvent: vi.fn(() => () => {}),
				},
			},
		});
		if (typeof globalThis.ResizeObserver === "undefined") {
			class ResizeObserverStub {
				observe(): void {}
				unobserve(): void {}
				disconnect(): void {}
			}
			globalThis.ResizeObserver = ResizeObserverStub;
		}
		openSessionFnRef.current = null;
	});

	afterEach(() => {
		cleanup();
		openSessionFnRef.current = null;
	});

	it("opens the detail stage dialog with full untruncated precheck output when clicking a skipped record", async () => {
		const user = userEvent.setup();
		let copiedText: string | null = null;
		vi.spyOn(navigator.clipboard, "writeText").mockImplementation(async (text) => {
			copiedText = text;
		});
		const openedSessions: Array<{ cwd: string; sessionPath: string | undefined }> = [];
		openSessionFnRef.current = async (cwd, sessionPath) => {
			openedSessions.push({ cwd, sessionPath });
		};

		render(
			<Provider store={createStore()}>
				<I18nextProvider i18n={i18n}>
					<ExecutionHistory taskId="task-1" />
				</I18nextProvider>
			</Provider>,
		);

		const skippedBadge = await screen.findByText("已跳过");
		await user.click(skippedBadge);

		const dialog = await screen.findByRole("dialog");
		expect(dialog.textContent).toContain("执行记录详情");
		expect(dialog.textContent).toContain("未满足运行条件");
		expect(dialog.textContent).toContain("1.2s");
		expect(dialog.textContent).toContain("FINAL_UNTRUNCATED_MARKER_LINE");
		expect(openedSessions).toEqual([]);

		await user.click(screen.getByRole("button", { name: "复制输出" }));
		expect(copiedText).toBe(LONG_PRECHECK_OUTPUT);
		expect(screen.getByRole("button", { name: "已复制" })).toBeTruthy();

		await user.click(screen.getByRole("button", { name: "关闭" }));
		await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
	});

	it("opens the session instead of the detail dialog when clicking a record with sessionPath", async () => {
		const user = userEvent.setup();
		const openedSessions: Array<{ cwd: string; sessionPath: string | undefined }> = [];
		openSessionFnRef.current = async (cwd, sessionPath) => {
			openedSessions.push({ cwd, sessionPath });
		};

		render(
			<Provider store={createStore()}>
				<I18nextProvider i18n={i18n}>
					<ExecutionHistory taskId="task-1" />
				</I18nextProvider>
			</Provider>,
		);

		const successPreview = await screen.findByText("Completed cleanly");
		await user.click(successPreview);

		expect(openedSessions).toEqual([{ cwd: "/workspace/repo", sessionPath: "/sessions/sess-1.jsonl" }]);
		expect(screen.queryByRole("dialog")).toBeNull();
	});
});
