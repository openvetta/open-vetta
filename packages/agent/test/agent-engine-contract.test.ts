import { Type } from "@sinclair/typebox";
import type { Message, ModelStreamResponse } from "@vetta/ai";
import { describe, expect, it } from "vitest";
import { runAgentTurn } from "../src/engine/run-agent-turn.js";
import type { AgentExecutionEvent, AgentTurnRequest, RuntimeToolDefinition } from "../src/engine/types.js";
import { AgentToolExecutionError } from "../src/tool-execution-error.js";
import { createAssistantMessage, createUserMessage, modelResponse } from "./support/engine-golden-fixtures.js";

const DEFAULT_LIMITS = {
	maxModelCalls: 10,
	maxToolCalls: 10,
	maxRecoveryAttempts: 1,
	checkpointTimeoutMs: 50,
} as const;

function request(responses: readonly ModelStreamResponse[]): AgentTurnRequest {
	let index = 0;
	return {
		messages: [createUserMessage("start")],
		resolveTools: async () => [],
		resolveModelCall: async () => {
			const response = responses[index];
			if (!response) throw new Error(`No response at index ${index}`);
			index += 1;
			return { callId: `call-${index}`, snapshotId: `snapshot-${index}`, response };
		},
		toolPolicy: { authorize: async () => undefined },
		limits: DEFAULT_LIMITS,
		signal: new AbortController().signal,
	};
}

async function collect(events: AsyncIterable<AgentExecutionEvent>): Promise<AgentExecutionEvent[]> {
	const collected: AgentExecutionEvent[] = [];
	for await (const event of events) collected.push(event);
	return collected;
}

describe("runAgentTurn failure and context contract", () => {
	it("stops before invoking the model when a model-call checkpoint fails", async () => {
		let modelCalls = 0;
		const run = runAgentTurn({
			...request([modelResponse(createAssistantMessage([{ type: "text", text: "unexpected" }]))]),
			resolveModelCall: async () => {
				modelCalls += 1;
				throw new Error("model should not be called");
			},
			checkpoint: async () => {
				throw new Error("checkpoint failed");
			},
		});

		const events = await collect(run.events);
		const result = await run.result;

		expect(modelCalls).toBe(0);
		expect(result).toMatchObject({ status: "failed", modelCalls: 0, failure: { message: "checkpoint failed" } });
		expect(events.at(-1)).toMatchObject({ type: "run_finish" });
	});

	it("fails the run when initial steering resolution rejects", async () => {
		const run = runAgentTurn({
			...request([modelResponse(createAssistantMessage([{ type: "text", text: "unexpected" }]))]),
			takeSteeringMessages: async () => {
				throw new Error("steering failed");
			},
		});

		await expect(run.result).resolves.toMatchObject({
			status: "failed",
			modelCalls: 0,
			failure: { message: "steering failed" },
		});
	});

	it("fails the run and settles events when model-call resolution throws", async () => {
		const run = runAgentTurn({
			...request([]),
			resolveModelCall: async () => {
				throw new Error("model stream factory failed");
			},
		});

		const events = await collect(run.events);
		await expect(run.result).resolves.toMatchObject({
			status: "failed",
			failure: { message: "model stream factory failed" },
		});
		expect(events.at(-1)).toMatchObject({ type: "run_finish" });
	});

	it("hands the triggering assistant message to the tool execution context", async () => {
		let executionMessages: readonly Message[] | undefined;
		const tool: RuntimeToolDefinition = {
			name: "inspect",
			description: "inspect",
			inputSchema: Type.Object({}),
			async execute(_input, context) {
				executionMessages = context.messages;
				return { content: [{ type: "text", text: "done" }], details: {} };
			},
		};
		const run = runAgentTurn({
			...request([
				modelResponse(
					createAssistantMessage([{ type: "toolCall", id: "call-1", name: "inspect", arguments: {} }], "toolUse"),
				),
				modelResponse(createAssistantMessage([{ type: "text", text: "complete" }])),
			]),
			resolveTools: async () => [tool],
		});

		await expect(run.result).resolves.toMatchObject({ status: "completed" });
		expect(executionMessages?.map(({ role }) => role)).toEqual(["user", "assistant"]);
		expect(executionMessages?.[1]).toMatchObject({
			role: "assistant",
			content: [{ type: "toolCall", id: "call-1", name: "inspect", arguments: {} }],
		});
	});

	it("preserves structured tool error details when a tool throws AgentToolExecutionError", async () => {
		const tool: RuntimeToolDefinition = {
			name: "failing",
			description: "Fails with structured details",
			inputSchema: Type.Object({}),
			async execute() {
				throw new AgentToolExecutionError("Capability is unavailable", {
					code: "capability_unavailable",
					retryable: true,
					metadata: { capabilityId: "failing" },
				});
			},
		};
		const run = runAgentTurn({
			...request([
				modelResponse(
					createAssistantMessage(
						[{ type: "toolCall", id: "tool-call-1", name: "failing", arguments: {} }],
						"toolUse",
					),
				),
				modelResponse(createAssistantMessage([{ type: "text", text: "recovered" }])),
			]),
			resolveTools: async () => [tool],
		});

		const result = await run.result;

		expect(result.status).toBe("completed");
		const toolResult = result.messages.find((message) => message.role === "toolResult");
		expect(toolResult).toMatchObject({
			isError: true,
			content: [{ type: "text", text: "Capability is unavailable" }],
			details: {
				code: "capability_unavailable",
				retryable: true,
				metadata: { capabilityId: "failing" },
			},
		});
	});
});
