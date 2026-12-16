import { describe, expect, it } from "vitest";
import { AUTOMATION_INTERVAL_MAX_MINUTES, isAutomationSchedule } from "./automation.js";

describe("isAutomationSchedule", () => {
	describe("interval", () => {
		it("accepts valid interval schedules", () => {
			expect(isAutomationSchedule({ kind: "interval", everyMinutes: 1, startAt: 0 })).toBe(true);
			expect(isAutomationSchedule({ kind: "interval", everyMinutes: 30, startAt: 1_700_000_000_000 })).toBe(true);
			expect(
				isAutomationSchedule({
					kind: "interval",
					everyMinutes: AUTOMATION_INTERVAL_MAX_MINUTES,
					startAt: 1_700_000_000_000,
				}),
			).toBe(true);
		});

		it("rejects missing required fields", () => {
			expect(isAutomationSchedule({ kind: "interval" })).toBe(false);
			expect(isAutomationSchedule({ kind: "interval", everyMinutes: 15 })).toBe(false);
			expect(isAutomationSchedule({ kind: "interval", startAt: 1_700_000_000_000 })).toBe(false);
		});

		it("rejects out-of-range everyMinutes", () => {
			expect(isAutomationSchedule({ kind: "interval", everyMinutes: 0, startAt: 1000 })).toBe(false);
			expect(isAutomationSchedule({ kind: "interval", everyMinutes: -5, startAt: 1000 })).toBe(false);
			expect(
				isAutomationSchedule({
					kind: "interval",
					everyMinutes: AUTOMATION_INTERVAL_MAX_MINUTES + 1,
					startAt: 1000,
				}),
			).toBe(false);
		});

		it("rejects non-integer everyMinutes and non-finite startAt", () => {
			expect(isAutomationSchedule({ kind: "interval", everyMinutes: 1.5, startAt: 1000 })).toBe(false);
			expect(isAutomationSchedule({ kind: "interval", everyMinutes: Number.NaN, startAt: 1000 })).toBe(false);
			expect(isAutomationSchedule({ kind: "interval", everyMinutes: Number.POSITIVE_INFINITY, startAt: 1000 })).toBe(
				false,
			);
			expect(isAutomationSchedule({ kind: "interval", everyMinutes: "15", startAt: 1000 })).toBe(false);
			expect(isAutomationSchedule({ kind: "interval", everyMinutes: 15, startAt: Number.NaN })).toBe(false);
			expect(isAutomationSchedule({ kind: "interval", everyMinutes: 15, startAt: Number.POSITIVE_INFINITY })).toBe(
				false,
			);
			expect(isAutomationSchedule({ kind: "interval", everyMinutes: 15, startAt: Number.NEGATIVE_INFINITY })).toBe(
				false,
			);
			expect(isAutomationSchedule({ kind: "interval", everyMinutes: 15, startAt: "1000" })).toBe(false);
		});

		it("rejects extra fields", () => {
			expect(
				isAutomationSchedule({
					kind: "interval",
					everyMinutes: 15,
					startAt: 1_700_000_000_000,
					extra: true,
				}),
			).toBe(false);
		});
	});
});
