import type { AgentMessage } from "@vetta/agent-core";
import {
	type Api,
	type AssistantMessage,
	AssistantMessageEventStream,
	type Model,
	type SimpleStreamOptions,
	type streamSimple,
} from "@vetta/ai";
import type { ModelCallSideRequest } from "@vetta/runtime-core/kernel";
import { describe, expect, it } from "vitest";
import {
	type CompactionPreparation,
	CompactionSummaryStallError,
	compact,
	completeSummaryStream,
	generateSummary,
} from "../src/compaction/index.js";
import { createFileOps } from "../src/compaction/summary-support.js";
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

describe("compaction summarized inside the conversation", () => {
	it("uses the conversation's own answer and keeps the file lists", async () => {
		const sideRequest = recordedSideRequest(
			"<analysis>draft</analysis><summary>## Primary Goal\nShip the compaction fix for the long-running task.\n\n## Next Steps\n1. Verify it.</summary>",
		);
		const fallback = recordedHistoryStream(
			"<summary>## Primary Goal\nWritten from the serialized history.</summary>",
		);

		const result = await compact(preparation(), MODEL, "key", undefined, undefined, {
			sideRequest,
			stream: fallback.stream,
		});

		expect(result.summary).toMatch(/^## Primary Goal\nShip the compaction fix/);
		expect(result.summary).not.toContain("draft");
		expect(result.summary).toContain("src/fix.ts");
		expect(sideRequest.maxTokens).toEqual([800]);
		expect(result.summary).not.toContain("serialized history");
		expect(fallback.requests).toBe(0);
	});

	it("falls back to the serialized history when the conversation answers without a summary", async () => {
		const sideRequest = recordedSideRequest("Let me keep working on the task instead.");
		const fallback = recordedHistoryStream(
			"<summary>## Primary Goal\nShip the compaction fix from the serialized history.</summary>",
		);

		const result = await compact(preparation(), MODEL, "key", undefined, undefined, {
			sideRequest,
			stream: fallback.stream,
		});

		expect(result.summary).toContain("from the serialized history");
		expect(fallback.requests).toBe(1);
	});
});

/** The serialized-history summary request, counted: each one is a full re-read of the conversation by the provider. */
function recordedHistoryStream(answer: string): { readonly stream: typeof streamSimple; readonly requests: number } {
	const recorded = {
		requests: 0,
		stream: (() => {
			recorded.requests += 1;
			return tricklingStream(1, 1, answer);
		}) as typeof streamSimple,
	};
	return recorded;
}

function recordedSideRequest(answer: string): ModelCallSideRequest & { readonly maxTokens: (number | undefined)[] } {
	const maxTokens: (number | undefined)[] = [];
	return {
		maxTokens,
		context: { messages: [] },
		stream: async (options) => {
			maxTokens.push(options.maxTokens);
			return tricklingStream(1, 1, answer);
		},
	};
}

function preparation(): CompactionPreparation {
	const fileOps = createFileOps();
	fileOps.edited.add("src/fix.ts");
	return {
		firstKeptEntryId: "entry-2",
		messagesToSummarize: [userMessage("Fix the compaction timeout")],
		turnPrefixMessages: [],
		isSplitTurn: false,
		tokensBefore: 100,
		fileOps,
		settings: { enabled: true, reserveTokens: 1_000, minFreePercent: 20, keepRecentTokens: 0 },
	};
}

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
