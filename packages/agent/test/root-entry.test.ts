import { describe, expect, it } from "vitest";
import * as root from "../src/index.js";

describe("agent-core root entry", () => {
	it("publishes the engine, structured error, and observation contracts", () => {
		expect(typeof root.runAgentTurn).toBe("function");
		expect(typeof root.validateAgentRunLimits).toBe("function");
		expect(typeof root.salvageTextToolCalls).toBe("function");
		expect(typeof root.AgentToolExecutionError).toBe("function");
		expect(typeof root.ToolCallSupersededError).toBe("function");
		expect(root.OUTPUT_LIMIT_EXHAUSTED_ERROR_CODE).toBe("AGENT_OUTPUT_LIMIT_EXHAUSTED");
	});

	it("does not publish the retired agent loop entry points", () => {
		expect("Agent" in root).toBe(false);
		expect("agentLoop" in root).toBe(false);
		expect("agentLoopContinue" in root).toBe(false);
		expect("streamProxy" in root).toBe(false);
	});
});
