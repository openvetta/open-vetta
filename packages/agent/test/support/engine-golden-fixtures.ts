import { Type } from "@sinclair/typebox";
import {
	type AssistantMessage,
	LanguageModelStream,
	type Message,
	type Model,
	type ModelStreamResponse,
	type UserMessage,
} from "@vetta/ai";
import { canonicalizeAssistantMessage, canonicalizeJsonValue } from "@vetta/ai/testkit";
import { runAgentTurn } from "../../src/engine/run-agent-turn.js";
import type { AgentTurnRequest, RuntimeToolDefinition } from "../../src/engine/types.js";

const limits = {
	maxModelCalls: 10,
	maxToolCalls: 10,
	maxRecoveryAttempts: 1,
	checkpointTimeoutMs: 50,
} as const;
const echoSchema = Type.Object({ value: Type.String() });

export interface ModernRunOptions {
	readonly tool?: RuntimeToolDefinition;
	readonly steering?: readonly (readonly Message[])[];
	readonly continuation?: readonly (readonly Message[])[];
}

export async function runModern(responses: readonly ModelStreamResponse[], options: ModernRunOptions = {}) {
	const steering = options.steering?.map((batch) => [...batch]);
	const continuation = options.continuation?.map((batch) => [...batch]);
	let index = 0;
	const request: AgentTurnRequest = {
		messages: [createUserMessage("start")],
		resolveTools: async () => (options.tool ? [options.tool] : []),
		resolveModelCall: async () => {
			const response = responses[index];
			if (!response) throw new Error(`No modern response at index ${index}`);
			index += 1;
			return { callId: `call-${index}`, snapshotId: `snapshot-${index}`, response };
		},
		toolPolicy: { authorize: async () => undefined },
		...(steering ? { takeSteeringMessages: async () => steering.shift() ?? [] } : {}),
		...(continuation ? { takeContinuationMessages: async () => continuation.shift() ?? [] } : {}),
		limits,
		signal: new AbortController().signal,
	};
	const run = runAgentTurn(request);
	for await (const _event of run.events) {
		// Drain the new stream so iterator and result are both exercised.
	}
	return await run.result;
}

export function modelResponse(message: AssistantMessage): ModelStreamResponse {
	const stream = new LanguageModelStream();
	stream.push({ type: "done", reason: message.stopReason === "toolUse" ? "toolUse" : "stop", message });
	return { events: stream, result: stream.result() };
}

export function modernTool(onExecute: () => void): RuntimeToolDefinition<typeof echoSchema> {
	return {
		name: "echo",
		description: "Echo a value",
		inputSchema: echoSchema,
		async execute(input) {
			onExecute();
			return { content: [{ type: "text", text: input.value }], details: { value: input.value } };
		},
	};
}

export function canonicalMessages(messages: readonly Message[]): unknown[] {
	return messages.map((message) => {
		if (message.role === "assistant") return canonicalizeAssistantMessage(message);
		if (message.role === "user") return { role: "user", content: canonicalizeJsonValue(message.content) };
		return {
			role: "toolResult",
			toolCallId: message.toolCallId,
			toolName: message.toolName,
			content: canonicalizeJsonValue(message.content),
			details: canonicalizeJsonValue(message.details),
			isError: message.isError,
		};
	});
}

function createUsage() {
	return {
		input: 0,
		output: 0,
		cacheRead: 0,
		cacheWrite: 0,
		totalTokens: 0,
		cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 },
	};
}

export function createModel(): Model<"openai-responses"> {
	return {
		id: "mock",
		name: "mock",
		api: "openai-responses",
		provider: "openai",
		baseUrl: "https://example.invalid",
		reasoning: false,
		input: ["text"],
		cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
		contextWindow: 8192,
		maxTokens: 2048,
	};
}

export function createAssistantMessage(
	content: AssistantMessage["content"],
	stopReason: AssistantMessage["stopReason"] = "stop",
): AssistantMessage {
	return {
		role: "assistant",
		content,
		api: "openai-responses",
		provider: "openai",
		model: "mock",
		usage: createUsage(),
		stopReason,
		timestamp: Date.now(),
	};
}

export function createUserMessage(text: string): UserMessage {
	return {
		role: "user",
		content: text,
		timestamp: Date.now(),
	};
}
