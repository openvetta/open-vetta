import { Value } from "@sinclair/typebox/value";
import { describe, expect, it } from "vitest";
import { ConversationMessageSchema } from "../src/conversation/record-schema.js";

function assistantWithCall(call: Record<string, unknown>) {
	return {
		role: "assistant",
		content: [{ type: "toolCall", id: "call-1", name: "mcp_docs_lookup", arguments: { query: "cache" }, ...call }],
		api: "openai-responses",
		provider: "openai",
		model: "test",
		usage: {
			input: 1,
			output: 1,
			cacheRead: 0,
			cacheWrite: 0,
			totalTokens: 2,
			cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 },
		},
		stopReason: "toolUse",
		timestamp: 1,
	};
}

describe("conversation tool calls that reached the model through the tool proxy", () => {
	it("persists the proxied marker next to the real tool name", () => {
		expect(Value.Check(ConversationMessageSchema, assistantWithCall({ proxied: true }))).toBe(true);
		expect(Value.Check(ConversationMessageSchema, assistantWithCall({}))).toBe(true);
	});

	it("rejects a marker that is not true", () => {
		expect(Value.Check(ConversationMessageSchema, assistantWithCall({ proxied: false }))).toBe(false);
		expect(Value.Check(ConversationMessageSchema, assistantWithCall({ proxied: "yes" }))).toBe(false);
	});
});
