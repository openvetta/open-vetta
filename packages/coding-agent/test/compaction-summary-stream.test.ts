import type { AgentMessage } from "@vetta/agent-core";
import {
	type Api,
	type AssistantMessage,
	AssistantMessageEventStream,
	type Model,
	type SimpleStreamOptions,
	type streamSimple,
} from "@vetta/ai";
import { describe, expect, it } from "vitest";
import { CompactionSummaryStallError, completeSummaryStream, generateSummary } from "../src/compaction/index.js";
import { classifyRuntimeFailure } from "../src/execution/failure-classification.js";

describe("compaction summary stream", () => {
	it("lets a slow summary finish as long as it keeps producing output", async () => {
		const result = await completeSummaryStream(() => tricklingStream(8, 15, "slow summary"), 50);

		expect(result.content).toEqual([{ type: "text", text: "slow summary" }]);
	});

	it("gives up on a silent summary, aborts its request and reports a retryable stall", async () => {
		let requestSignal: AbortSignal | undefined;
		const completion = completeSummaryStream((signal) => {
			requestSignal = signal;
			return new AssistantMessageEventStream();
		}, 20);

		const error = await completion.catch((reason: unknown) => reason);

		expect(error).toBeInstanceOf(CompactionSummaryStallError);
		expect(requestSignal?.aborted).toBe(true);
		expect(classifyRuntimeFailure(error)).toBe("transient");
	});

	it("retries a stalled history summary and reasons at the conversation's level", async () => {
		const requests: (SimpleStreamOptions | undefined)[] = [];
		const stream: typeof streamSimple = (_model, _context, options) => {
			requests.push(options);
			return requests.length === 1
				? new AssistantMessageEventStream()
				: tricklingStream(1, 1, "<summary>## Primary Goal\nShip the fix</summary>");
		};

		const summary = await generateSummary(
			[userMessage("Fix the compaction timeout")],
			MODEL,
			1_000,
			"key",
			undefined,
			undefined,
			undefined,
			{ stream, stallTimeoutMs: 20, reasoning: "low", wait: async () => undefined },
		);

		expect(summary).toContain("Ship the fix");
		expect(requests).toHaveLength(2);
		expect(requests.map((options) => options?.reasoning)).toEqual(["low", "low"]);
	});
});

function tricklingStream(chunks: number, intervalMs: number, text: string): AssistantMessageEventStream {
	const stream = new AssistantMessageEventStream();
	const partial = assistantMessage("");
	void (async () => {
		stream.push({ type: "start", partial });
		for (let index = 0; index < chunks; index += 1) {
			await new Promise((resolve) => setTimeout(resolve, intervalMs));
			stream.push({ type: "text_delta", contentIndex: 0, delta: "", partial });
		}
		stream.push({ type: "done", reason: "stop", message: assistantMessage(text) });
	})();
	return stream;
}

function assistantMessage(text: string): AssistantMessage {
	return {
		role: "assistant",
		content: [{ type: "text", text }],
		api: MODEL.api,
		provider: MODEL.provider,
		model: MODEL.id,
		usage: {
			input: 0,
			output: 0,
			cacheRead: 0,
			cacheWrite: 0,
			totalTokens: 0,
			cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 },
		},
		stopReason: "stop",
		timestamp: 1,
	};
}

function userMessage(text: string): AgentMessage {
	return { role: "user", content: text, timestamp: 1 };
}

const MODEL: Model<Api> = {
	id: "summary-model",
	name: "Summary Model",
	api: "openai-responses",
	provider: "test",
	baseUrl: "https://example.test",
	reasoning: true,
	input: ["text"],
	cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
	contextWindow: 100_000,
	maxTokens: 1_000,
};
