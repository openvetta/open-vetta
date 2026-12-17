import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createPacedAssistantStream } from "../src/testing/paced-assistant-stream.js";
import type { AssistantMessageEvent, Model } from "../src/types.js";

const model: Model<"paced"> = {
	id: "paced-model",
	name: "Paced Model",
	api: "paced",
	provider: "test",
	baseUrl: "https://example.test",
	reasoning: false,
	input: ["text"],
	cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
	contextWindow: 1000,
	maxTokens: 100,
};

const timing = { firstEventMs: 100, charsPerSecond: 100, chunkChars: 5 };

async function collect(stream: AsyncIterable<AssistantMessageEvent>): Promise<AssistantMessageEvent[]> {
	const events: AssistantMessageEvent[] = [];
	for await (const event of stream) events.push(event);
	return events;
}

describe("createPacedAssistantStream", () => {
	beforeEach(() => vi.useFakeTimers());
	afterEach(() => vi.useRealTimers());

	it("streams text in chunks at the configured pace before finishing", async () => {
		const stream = createPacedAssistantStream(model, { text: "hello world" }, timing);
		const types: string[] = [];
		const done = (async () => {
			for await (const event of stream) types.push(event.type);
		})();

		await vi.advanceTimersByTimeAsync(99);
		expect(types).toEqual([]);

		// 11 个字符、每块 5 个、每块 50ms：首事件在 100ms，之后约 150ms 输出完。
		await vi.advanceTimersByTimeAsync(200);
		await done;
		expect(types).toEqual(["start", "text_start", "text_delta", "text_delta", "text_delta", "text_end", "done"]);
		const message = await stream.result();
		expect(message.content).toEqual([{ type: "text", text: "hello world" }]);
		expect(message.stopReason).toBe("stop");
	});

	it("ends a tool-calling turn with complete arguments and a toolUse stop reason", async () => {
		const stream = createPacedAssistantStream(
			model,
			{ text: "ok", toolCalls: [{ id: "call-1", name: "read", arguments: { path: "a.txt" } }] },
			timing,
		);
		const done = collect(stream);
		await vi.runAllTimersAsync();
		const events = await done;

		const end = events.find((event) => event.type === "toolcall_end");
		expect(end?.type === "toolcall_end" && end.toolCall).toEqual({
			type: "toolCall",
			id: "call-1",
			name: "read",
			arguments: { path: "a.txt" },
		});
		const message = await stream.result();
		expect(message.stopReason).toBe("toolUse");
		expect(message.content.map((block) => block.type)).toEqual(["text", "toolCall"]);
	});

	it("stops emitting and reports aborted when the signal fires mid-stream", async () => {
		const controller = new AbortController();
		const stream = createPacedAssistantStream(
			model,
			{ text: "a long reply that is aborted" },
			timing,
			controller.signal,
		);
		const done = collect(stream);
		await vi.advanceTimersByTimeAsync(160);
		controller.abort();
		await vi.runAllTimersAsync();
		const events = await done;

		expect(events.at(-1)?.type).toBe("error");
		expect(events.some((event) => event.type === "done")).toBe(false);
		expect((await stream.result()).stopReason).toBe("aborted");
	});
});
