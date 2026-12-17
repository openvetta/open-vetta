import { describe, expect, it } from "vitest";
import {
	aggregatePromptCacheUsage,
	calculatePromptCacheMetrics,
	measuresPromptContext,
} from "../src/protocol/usage.js";

describe("calculatePromptCacheMetrics", () => {
	it("uses the disjoint input, cache-read, and cache-write prompt denominator", () => {
		expect(
			calculatePromptCacheMetrics({
				input: 20,
				cacheRead: 70,
				cacheWrite: 10,
				cacheUsageReporting: "read-write",
			}),
		).toEqual({
			promptTokens: 100,
			readObserved: true,
			writeObserved: true,
			tokenHitRate: 0.7,
			writeRate: 0.1,
		});
	});

	it("distinguishes an observed zero from unavailable cache data", () => {
		expect(
			calculatePromptCacheMetrics({
				input: 100,
				cacheRead: 0,
				cacheWrite: 0,
				cacheUsageReporting: "read-only",
			}),
		).toMatchObject({ readObserved: true, tokenHitRate: 0, writeRate: null });

		expect(calculatePromptCacheMetrics({ input: 100, cacheRead: 0, cacheWrite: 0 })).toMatchObject({
			readObserved: false,
			tokenHitRate: null,
			writeRate: null,
		});
	});

	it("aggregates only observable calls and reports observation coverage", () => {
		expect(
			aggregatePromptCacheUsage([
				{ input: 20, cacheRead: 70, cacheWrite: 10, cacheUsageReporting: "read-write" },
				{ input: 50, cacheRead: 50, cacheWrite: 0, cacheUsageReporting: "read-only" },
				{ input: 100, cacheRead: 0, cacheWrite: 0 },
			]),
		).toEqual({
			calls: 3,
			readObservedCalls: 2,
			writeObservedCalls: 1,
			hitCalls: 2,
			promptTokens: 300,
			readObservedPromptTokens: 200,
			writeObservedPromptTokens: 100,
			cacheReadTokens: 120,
			cacheWriteTokens: 10,
			tokenHitRate: 0.6,
			requestHitRate: 1,
			readCallCoverage: 2 / 3,
			readTokenCoverage: 2 / 3,
			writeRate: 0.1,
			writeCallCoverage: 1 / 3,
		});
	});
});

describe("measuresPromptContext", () => {
	const toolCall = [{ type: "toolCall" }];
	const usage = (input: number, output: number, cacheRead = 0) => ({ input, output, cacheRead, cacheWrite: 0 });

	it("accepts a call that reports its prompt and output", () => {
		expect(measuresPromptContext({ usage: usage(4_749, 2_504, 207_549), content: toolCall })).toBe(true);
	});

	it.each([
		["no tokens at all", usage(0, 0)],
		["output without prompt tokens", usage(0, 563)],
		// Antigravity 网关给同一轮的后续工具调用回 1 个缓存命中、0 输出的占位用量。
		["a one-token placeholder prompt with no output", usage(0, 0, 1)],
	])("rejects placeholder usage with %s", (_label, placeholder) => {
		expect(measuresPromptContext({ usage: placeholder, content: toolCall })).toBe(false);
	});

	it("accepts a prompt-only measurement when the call returned no content", () => {
		expect(measuresPromptContext({ usage: usage(120, 0), content: [] })).toBe(true);
	});
});
