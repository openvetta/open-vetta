// @vitest-environment jsdom
import type { BatchProject, BatchTask } from "@shared/store/atoms";
import { act, renderHook } from "@testing-library/react";
import i18next from "i18next";
import type { ReactNode } from "react";
import { I18nextProvider } from "react-i18next";
import { beforeEach, describe, expect, it } from "vitest";
import { resources } from "../../../../shared/i18n/resources";
import { useBatchTaskCardModel } from "./useBatchTaskCardModel";
import { useBatchTaskGridModel } from "./useBatchTaskGridModel";
import type { BatchTaskListActions } from "./useBatchTaskListModel";
import { useBatchTaskProjectBlockModel } from "./useBatchTaskProjectBlockModel";

const i18n = i18next.createInstance();
const wrapper = ({ children }: { children: ReactNode }) => <I18nextProvider i18n={i18n}>{children}</I18nextProvider>;

function failedTask(extra: Partial<BatchTask>): BatchTask {
	return { id: "t", name: "t", cwd: "/t", sourcePath: "/s", status: "failed", createdAt: 1, updatedAt: 1, ...extra };
}

const timeout = failedTask({
	error: "任务超时（5 分钟未完成）",
	failure: { code: "timeout", params: { minutes: 5 } },
});
const queued = new Set<string>();
const visible = [timeout];
const project: BatchProject = {
	id: "/p",
	name: "p",
	prompt: "",
	concurrency: 1,
	tasks: visible,
	createdAt: 1,
	updatedAt: 1,
};

describe("batch task failure reason", () => {
	beforeEach(async () => {
		await i18n.init({ resources, lng: "zh", interpolation: { escapeValue: false } });
	});

	it("follows a language switch everywhere a task is listed", async () => {
		const { result } = renderHook(
			() => [
				useBatchTaskCardModel(timeout, false).task.error,
				useBatchTaskGridModel(visible, queued).visibleTasks[0].error,
				useBatchTaskProjectBlockModel(project, {} as BatchTaskListActions, queued, () => {}).tasks[0].error,
			],
			{ wrapper },
		);
		expect(result.current).toEqual(Array(3).fill("任务超时（5 分钟未完成）"));

		await act(async () => {
			await i18n.changeLanguage("en");
		});

		expect(result.current).toEqual(Array(3).fill("Task timed out (not finished within 5 minutes)"));
	});

	it("shows errors without a structured reason as stored", async () => {
		await i18n.changeLanguage("en");
		const legacy = failedTask({ error: "应用异常退出" });
		const { result } = renderHook(() => useBatchTaskCardModel(legacy, false).task.error, { wrapper });
		expect(result.current).toBe("应用异常退出");
	});
});
