import { Type } from "@sinclair/typebox";
import { afterEach, describe, expect, it, vi } from "vitest";
import { getClientUserAgent, setClientVersion } from "../src/client-identity.js";
import { getOAuthProviders, streamSimple } from "../src/index.js";
import { buildCodexHeaders } from "../src/providers/openai-codex/request.js";
import { sseResponse } from "../src/testing/provider-test-transport.js";
import type { Context, FetchFunction, Model } from "../src/types.js";

const anthropicModel: Model<"anthropic-messages"> = {
	id: "claude-sonnet-4-5",
	name: "Claude Sonnet 4.5",
	api: "anthropic-messages",
	provider: "anthropic",
	baseUrl: "https://api.anthropic.com",
	reasoning: false,
	input: ["text"],
	cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
	contextWindow: 200_000,
	maxTokens: 4_096,
};

const geminiCliModel: Model<"google-gemini-cli"> = {
	id: "gemini-2.5-pro",
	name: "Gemini 2.5 Pro",
	api: "google-gemini-cli",
	provider: "google-gemini-cli",
	baseUrl: "https://cloudcode-pa.googleapis.com",
	reasoning: false,
	input: ["text"],
	cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
	contextWindow: 1_000_000,
	maxTokens: 8_192,
};

const context: Context = {
	systemPrompt: "S",
	messages: [{ role: "user", content: "hi", timestamp: 1 }],
	tools: [{ name: "read", description: "Read a file", parameters: Type.Object({ path: Type.String() }) }],
};

function createAnthropicSse(): Response {
	return sseResponse([
		{
			event: "message_start",
			data: {
				type: "message_start",
				message: {
					id: "msg_1",
					type: "message",
					role: "assistant",
					model: anthropicModel.id,
					content: [],
					stop_reason: null,
					stop_sequence: null,
					usage: { input_tokens: 1, output_tokens: 1 },
				},
			},
		},
		{
			event: "content_block_start",
			data: { type: "content_block_start", index: 0, content_block: { type: "text", text: "ok" } },
		},
		{ event: "content_block_stop", data: { type: "content_block_stop", index: 0 } },
		{
			event: "message_delta",
			data: { type: "message_delta", delta: { stop_reason: "end_turn" }, usage: { output_tokens: 1 } },
		},
		{ event: "message_stop", data: { type: "message_stop" } },
	]);
}

function createGeminiCliSse(): Response {
	return sseResponse([
		{
			data: {
				response: {
					candidates: [{ content: { role: "model", parts: [{ text: "ok" }] }, finishReason: "STOP" }],
					usageMetadata: { promptTokenCount: 1, candidatesTokenCount: 1, totalTokenCount: 2 },
				},
			},
		},
	]);
}

afterEach(() => {
	vi.restoreAllMocks();
});

describe("vendor identity honesty", () => {
	it("T1: rejects Anthropic subscription tokens before making any HTTP request", async () => {
		let calls = 0;
		const fetch: FetchFunction = async () => {
			calls += 1;
			return createAnthropicSse();
		};
		const result = await streamSimple(anthropicModel, context, { apiKey: "sk-ant-oat01-fake", fetch }).result();
		expect(result.stopReason).toBe("error");
		expect(result.errorMessage).toContain("subscription tokens");
		expect(calls).toBe(0);
	});

	it("T2: rejects Anthropic subscription tokens with surrounding whitespace", async () => {
		let calls = 0;
		const fetch: FetchFunction = async () => {
			calls += 1;
			return createAnthropicSse();
		};
		const result = await streamSimple(anthropicModel, context, { apiKey: "  sk-ant-oat01-fake\n", fetch }).result();
		expect(result.stopReason).toBe("error");
		expect(result.errorMessage).toContain("subscription tokens");
		expect(calls).toBe(0);
	});

	it("T3: normal Anthropic API key sends no Claude Code headers, prompt, or renamed tools", async () => {
		const captured: { headers: Headers; body: Record<string, unknown> }[] = [];
		const fetch: FetchFunction = async (_input, init) => {
			captured.push({
				headers: new Headers(init?.headers),
				body: JSON.parse(String(init?.body ?? "{}")) as Record<string, unknown>,
			});
			return createAnthropicSse();
		};
		const result = await streamSimple(anthropicModel, context, { apiKey: "sk-ant-api03-fake", fetch }).result();
		expect(result.stopReason).toBe("stop");
		expect(captured).toHaveLength(1);
		const headers = captured[0]!.headers;
		const body = captured[0]!.body as {
			system?: Array<{ text?: string }>;
			tools?: Array<{ name?: string }>;
		};
		expect(headers.get("x-app")).toBeNull();
		expect(headers.get("user-agent") ?? "").not.toContain("claude-cli");
		expect(headers.get("anthropic-beta") ?? "").not.toContain("claude-code-20250219");
		expect(headers.get("anthropic-beta") ?? "").not.toContain("oauth-2025-04-20");
		for (const block of body.system ?? []) {
			expect(block.text ?? "").not.toContain("Claude Code");
		}
		expect(body.tools?.[0]?.name).toBe("read");
	});

	it("T4: Codex identifies as Vetta, not pi", () => {
		setClientVersion("9.9.9");
		const headers = buildCodexHeaders(undefined, undefined, "acc-1", "tok-1");
		expect(headers.get("originator")).toBe("vetta");
		const ua = headers.get("User-Agent") ?? "";
		expect(ua.startsWith("Vetta/9.9.9 (")).toBe(true);
		expect(ua).not.toContain("pi (");
	});

	it("T5: Gemini CLI identifies as Vetta and omits spoofed headers and Antigravity prompt", async () => {
		setClientVersion("9.9.9");
		const captured: { headers: Headers; body: Record<string, unknown> }[] = [];
		vi.spyOn(globalThis, "fetch").mockImplementation(async (_input, init) => {
			captured.push({
				headers: new Headers(init?.headers),
				body: JSON.parse(String(init?.body ?? "{}")) as Record<string, unknown>,
			});
			return createGeminiCliSse();
		});
		const apiKey = JSON.stringify({ token: "tok-1", projectId: "proj-1" });
		const result = await streamSimple(geminiCliModel, context, { apiKey }).result();
		expect(result.stopReason).toBe("stop");
		expect(captured).toHaveLength(1);
		const headers = captured[0]!.headers;
		const body = captured[0]!.body as {
			userAgent?: string;
			request?: { systemInstruction?: { parts?: Array<{ text?: string }> } };
		};
		expect(headers.get("User-Agent")).toBe(getClientUserAgent());
		expect(headers.get("X-Goog-Api-Client")).toBeNull();
		expect(body.userAgent).toBe("vetta");
		const sysText = (body.request?.systemInstruction?.parts ?? []).map((p) => p.text ?? "").join("\n");
		expect(sysText).not.toContain("Antigravity");
	});

	it("T6: built-in OAuth registry contains no impersonating providers", () => {
		const ids = getOAuthProviders().map((p) => p.id);
		expect(ids).not.toContain("anthropic");
		expect(ids).not.toContain("github-copilot");
		expect(ids).not.toContain("openai-codex");
		expect(ids).not.toContain("google-gemini-cli");
		expect(ids).not.toContain("google-antigravity");
	});
});
