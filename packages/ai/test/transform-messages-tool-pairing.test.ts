import type OpenAI from "openai";
import { describe, expect, it } from "vitest";
import { resolveOpenAICompletionsCompat } from "../src/providers/openai-completions/compatibility.js";
import { convertMessages } from "../src/providers/openai-completions/messages.js";
import type { AssistantMessage, Message, Model, ToolCall, ToolResultMessage } from "../src/types.js";

const model: Model<"openai-completions"> = {
	id: "gpt-4o-mini",
	name: "GPT-4o mini",
	api: "openai-completions",
	provider: "openai",
	baseUrl: "https://api.openai.com/v1",
	reasoning: false,
	input: ["text"],
	cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
	contextWindow: 128_000,
};
const compat = resolveOpenAICompletionsCompat(model);

function user(text: string): Message {
	return { role: "user", content: text, timestamp: 1 };
}

function toolCall(id: string, name = "read"): ToolCall {
	return { type: "toolCall", id, name, arguments: {} };
}

function assistantCalls(ids: readonly string[], stopReason: AssistantMessage["stopReason"]): AssistantMessage {
	return {
		role: "assistant",
		content: ids.map((id) => toolCall(id)),
		api: "openai-completions",
		provider: "openai",
		model: "gpt-4o-mini",
		usage: {
			input: 0,
			output: 0,
			cacheRead: 0,
			cacheWrite: 0,
			totalTokens: 0,
			cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 },
		},
		stopReason,
		timestamp: 2,
	} as AssistantMessage;
}

function toolResult(id: string): ToolResultMessage {
	return {
		role: "toolResult",
		toolCallId: id,
		toolName: "read",
		content: [{ type: "text", text: "ok" }],
		isError: false,
		timestamp: 3,
	};
}

function roles(messages: readonly Message[]): string[] {
	return convertMessages(model, { messages: [...messages] }, compat).map((message) => message.role);
}

function toolCallIds(messages: readonly Message[]): string[] {
	return convertMessages(model, { messages: [...messages] }, compat)
		.filter((message): message is OpenAI.Chat.Completions.ChatCompletionToolMessageParam => message.role === "tool")
		.map((message) => message.tool_call_id);
}

describe("transformMessages tool call pairing", () => {
	it("aborted assistant tool call 的结果不会作为孤立 tool 消息发给服务商", () => {
		const messages = [user("go"), assistantCalls(["c1"], "aborted"), toolResult("c1"), user("retry")];
		const converted = convertMessages(model, { messages }, compat);
		expect(converted.map((message) => message.role)).toEqual(["user", "user"]);
		expect(converted.some((message) => message.role === "tool")).toBe(false);
	});

	it("部分工具结果缺失时在下一个消息前补齐对应结果", () => {
		const messages = [user("go"), assistantCalls(["c1", "c2"], "toolUse"), toolResult("c1"), user("follow up")];
		const converted = convertMessages(model, { messages }, compat);
		expect(converted.map((message) => message.role)).toEqual(["user", "assistant", "tool", "tool", "user"]);
		expect(toolCallIds(messages)).toEqual(["c1", "c2"]);
		const synthetic = converted[3];
		expect(synthetic).toMatchObject({
			role: "tool",
			tool_call_id: "c2",
			content: "No result provided",
		});
	});

	it("历史停在带工具调用的 assistant 时也补齐结果", () => {
		const messages = [user("go"), assistantCalls(["c3"], "toolUse")];
		expect(roles(messages)).toEqual(["user", "assistant", "tool"]);
		expect(toolCallIds(messages)).toEqual(["c3"]);
	});
});
