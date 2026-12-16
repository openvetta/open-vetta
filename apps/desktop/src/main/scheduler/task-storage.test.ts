import { describe, expect, it } from "vitest";
import { nextLastRunFields } from "./task-storage.js";

describe("updateTaskLastRun fields", () => {
	it("keeps the previous lastRunStatus when a run is skipped while still recording the time", () => {
		expect(nextLastRunFields({ lastRunAt: 10, lastRunStatus: "success" }, "skipped", 20)).toEqual({
			lastRunAt: 20,
			lastRunStatus: "success",
		});
		expect(nextLastRunFields({ lastRunAt: 10, lastRunStatus: null }, "skipped", 20)).toEqual({
			lastRunAt: 20,
			lastRunStatus: null,
		});
	});

	it("replaces the status after an executed run succeeds or fails", () => {
		expect(nextLastRunFields({ lastRunAt: 10, lastRunStatus: "failed" }, "success", 20)).toEqual({
			lastRunAt: 20,
			lastRunStatus: "success",
		});
		expect(nextLastRunFields({ lastRunAt: 10, lastRunStatus: "success" }, "failed", 20)).toEqual({
			lastRunAt: 20,
			lastRunStatus: "failed",
		});
	});
});
