import { describe, expect, it } from "vitest";
import { validateAgentRunLimits } from "../src/engine/limits.js";
import type { AgentRunLimits } from "../src/engine/types.js";

const VALID_LIMITS: AgentRunLimits = {
	maxModelCalls: 10,
	maxToolCalls: 10,
	maxRecoveryAttempts: 2,
	checkpointTimeoutMs: 50,
};

describe("validateAgentRunLimits", () => {
	it("accepts omitted call caps and a zero recovery budget", () => {
		expect(() => validateAgentRunLimits({ maxRecoveryAttempts: 0, checkpointTimeoutMs: 300_000 })).not.toThrow();
		expect(() => validateAgentRunLimits(VALID_LIMITS)).not.toThrow();
	});

	it.each([
		["maxModelCalls", 0],
		["maxModelCalls", -1],
		["maxToolCalls", 1.5],
		["maxRecoveryAttempts", -1],
		["checkpointTimeoutMs", 0],
		["deadlineMs", 0],
	] satisfies [keyof AgentRunLimits, number][])("rejects invalid %s=%s", (field, value) => {
		expect(() => validateAgentRunLimits({ ...VALID_LIMITS, [field]: value })).toThrow(RangeError);
	});
});
