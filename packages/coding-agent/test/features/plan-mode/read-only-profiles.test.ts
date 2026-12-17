import type { RuntimeToolDefinition } from "@vetta/runtime-core/kernel";
import { describe, expect, it } from "vitest";
import {
	composePlanModeToolSelection,
	createReadOnlyToolInterceptor,
	evaluatePlanModeToolCall,
	isToolVisibleInPlanMode,
} from "../../../src/features/plan-mode/index.js";
import { DynamicContributionCatalog } from "../../../src/interception/contribution-catalog.js";
import type { CodingAgentToolInterceptor } from "../../../src/interception/tool/contracts.js";
import { wrapRuntimeToolsWithInterceptionPipeline } from "../../../src/interception/tool/pipeline.js";

describe("swarm coordinator read-only profile", () => {
	it("keeps read-only and swarm tools on the coordinator's surface and drops every other way to delegate", () => {
		for (const name of ["read", "grep", "bash", "shell", "todo", "ask_user_question", "swarm_spawn", "board_post"]) {
			expect(isToolVisibleInPlanMode(name, "swarm-coordinator")).toBe(true);
		}
		for (const name of [
			"spawn_agent",
			"exit_plan_mode",
			"list_agents",
			"wait_agent",
			"interrupt_agent",
			"dispatch_workflows",
			"write",
			"edit",
			"mcp__github__push",
		]) {
			expect(isToolVisibleInPlanMode(name, "swarm-coordinator")).toBe(false);
		}
	});

	it("does not force exit_plan_mode onto the coordinator's surface", () => {
		const select = composePlanModeToolSelection(
			() => true,
			() => true,
			"swarm-coordinator",
		);

		expect(select("exit_plan_mode")).toBe(false);
		expect(select("swarm_land")).toBe(true);
		expect(
			composePlanModeToolSelection(
				() => true,
				(name) => name !== "board_read",
				"swarm-coordinator",
			)("board_read"),
		).toBe(false);
	});

	it("allows read-only commands and swarm tools but blocks writes and subagents with swarm guidance", () => {
		expect(evaluatePlanModeToolCall("bash", { command: "git diff" }, "swarm-coordinator")).toEqual({ allowed: true });
		expect(evaluatePlanModeToolCall("swarm_land", { worker: "alice" }, "swarm-coordinator")).toEqual({
			allowed: true,
		});
		for (const [name, input] of [
			["bash", { command: "npm install" }],
			["write", {}],
			["spawn_agent", { agent_type: "explorer" }],
			["exit_plan_mode", {}],
		] as const) {
			const verdict = evaluatePlanModeToolCall(name, input, "swarm-coordinator");
			expect(verdict.allowed).toBe(false);
			if (!verdict.allowed) {
				expect(verdict.reason).toContain("coordinator");
				expect(verdict.reason).not.toContain("exit_plan_mode to submit");
			}
		}
	});

	it("blocks a write in the same turn once a live swarm makes the session a coordinator", async () => {
		let coordinating = false;
		const catalog = new DynamicContributionCatalog<CodingAgentToolInterceptor>();
		catalog.register({
			sourceId: "swarm",
			localId: "coordinator-gate",
			revision: "turn",
			order: 50,
			value: createReadOnlyToolInterceptor("swarm-coordinator", () => coordinating),
		});
		const writes: string[] = [];
		const write = wrapRuntimeToolsWithInterceptionPipeline(new Map([["write", writeTool(writes)]]), catalog).get(
			"write",
		);
		if (!write) throw new Error("Expected wrapped write tool");

		await write.execute(request({ path: "a.ts" }, "call-1"));
		coordinating = true;
		await expect(write.execute(request({ path: "b.ts" }, "call-2"))).rejects.toThrow(/coordinator/);

		expect(writes).toEqual(["a.ts"]);
	});
});

function writeTool(writes: string[]): RuntimeToolDefinition {
	return {
		name: "write",
		label: "write",
		description: "write",
		inputSchema: { type: "object" },
		execute: async ({ input }) => {
			writes.push(String(input.path));
			return { content: [{ type: "text", text: "ok" }], details: input };
		},
	};
}

function request(input: Readonly<Record<string, unknown>>, toolCallId: string) {
	return { sessionId: "session", turnId: "turn-1", toolCallId, input, signal: new AbortController().signal };
}
