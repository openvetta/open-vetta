import { describe, expect, it } from "vitest";
import { buildOpenAICompletionsParams } from "../src/providers/openai-completions/request.js";
import type { Context, Model } from "../src/types.js";

const context: Context = { systemPrompt: "", messages: [{ role: "user", content: "hi", timestamp: 1 }] };

function model(overrides: Partial<Model<"openai-completions">> = {}): Model<"openai-completions"> {
	return {
		id: "gpt",
		name: "GPT",
		api: "openai-completions",
		provider: "relay",
		baseUrl: "http://127.0.0.1:3425/v1",
		reasoning: true,
		input: ["text"],
		cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
		contextWindow: 128_000,
		maxTokens: 8_000,
		...overrides,
	};
}

describe("openai-completions prompt cache key", () => {
	it("keys each request by session so a pooled relay can keep the session on one cache", () => {
		expect(buildOpenAICompletionsParams(model(), context, { sessionId: "session-1" }).prompt_cache_key).toBe(
			"session-1",
		);
		expect(
			buildOpenAICompletionsParams(model(), context, { sessionId: "member", promptCacheKey: "team" })
				.prompt_cache_key,
		).toBe("team");
	});

	it("leaves the key out when caching is off, there is no session, or the provider rejects unknown fields", () => {
		expect(buildOpenAICompletionsParams(model(), context)).not.toHaveProperty("prompt_cache_key");
		expect(
			buildOpenAICompletionsParams(model(), context, { sessionId: "session-1", cacheRetention: "none" }),
		).not.toHaveProperty("prompt_cache_key");
		expect(
			buildOpenAICompletionsParams(model({ provider: "mistral", baseUrl: "https://api.mistral.ai/v1" }), context, {
				sessionId: "session-1",
			}),
		).not.toHaveProperty("prompt_cache_key");
		expect(
			buildOpenAICompletionsParams(model({ compat: { supportsPromptCacheKey: false } }), context, {
				sessionId: "session-1",
			}),
		).not.toHaveProperty("prompt_cache_key");
	});
});
