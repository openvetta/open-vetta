import type { AgentModelCallLifecycle } from "@vetta/agent-core";
import { type AssistantMessage, AssistantMessageEventStream, type Context, type Model } from "@vetta/ai";
import { describe, expect, it } from "vitest";
import { wrapStreamFnWithModelCallLifecycle } from "../../src/kernel/context-composition-lifecycle.js";

const MODEL: Model<"openai-responses"> = {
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

const CONTEXT: Context = { systemPrompt: "system", messages: [] };

function assistantMessage(stopReason: AssistantMessage["stopReason"], input: number): AssistantMessage {
	return {
		role: "assistant",
		content: [{ type: "text", text: "done" }],
		api: "openai-responses",
		provider: "openai",
		model: "mock",
		usage: {
			input,
			output: 2,
			cacheRead: 0,
			cacheWrite: 0,
			totalTokens: input + 2,
			cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 },
		},
		stopReason,
		timestamp: 3,
	};
}

describe("wrapStreamFnWithModelCallLifecycle", () => {
	it("publishes the prepared report before the provider and the completed report before the terminal event", async () => {
		const calls: string[] = [];
		const lifecycle: AgentModelCallLifecycle = {
			prepared() {
				calls.push("prepared");
			},
			completed(_context, message) {
				calls.push(`completed:${message.usage.input}`);
			},
			failed() {
				calls.push("failed");
			},
		};
		const wrapped = wrapStreamFnWithModelCallLifecycle(lifecycle, async (_model, context) => {
			calls.push(`provider:${context.systemPrompt}`);
			const response = new AssistantMessageEventStream();
			queueMicrotask(() => response.push({ type: "done", reason: "stop", message: assistantMessage("stop", 12) }));
			return response;
		});

		const response = await wrapped(MODEL, CONTEXT);
		for await (const event of response) calls.push(`event:${event.type}`);
		await response.result();

		expect(calls).toEqual(["prepared", "provider:system", "completed:12", "event:done"]);
	});

	it("reports provider failures with the prepared context", async () => {
		const failures: { context: Readonly<Context>; error: unknown }[] = [];
		const errorMessage = assistantMessage("error", 0);
		const lifecycle: AgentModelCallLifecycle = {
			prepared() {},
			completed() {},
			failed(context, error) {
				failures.push({ context, error });
			},
		};
		const wrapped = wrapStreamFnWithModelCallLifecycle(lifecycle, () => {
			const response = new AssistantMessageEventStream();
			queueMicrotask(() => response.push({ type: "error", reason: "error", error: errorMessage }));
			return response;
		});

		const response = await wrapped(MODEL, CONTEXT);
		const events = [];
		for await (const event of response) events.push(event);

		expect(events.at(-1)?.type).toBe("error");
		await expect(response.result()).resolves.toMatchObject({ stopReason: "error" });
		expect(failures).toHaveLength(1);
		expect(failures[0]?.context).toMatchObject({ systemPrompt: "system" });
		expect(failures[0]?.error).toBe(errorMessage);
	});

	it("keeps the terminal error event when the provider result also rejects", async () => {
		const failures: { context: Readonly<Context>; error: unknown }[] = [];
		const errorMessage = assistantMessage("error", 0);
		const lifecycle: AgentModelCallLifecycle = {
			prepared() {},
			completed() {},
			failed(context, error) {
				failures.push({ context, error });
			},
		};
		const wrapped = wrapStreamFnWithModelCallLifecycle(lifecycle, () => {
			const response = new AssistantMessageEventStream();
			queueMicrotask(() => response.push({ type: "error", reason: "error", error: errorMessage }));
			response.result = () => Promise.reject(new Error("provider transport failed"));
			return response;
		});

		const response = await wrapped(MODEL, CONTEXT);
		const events = [];
		for await (const event of response) events.push(event);

		expect(events.at(-1)).toMatchObject({ type: "error", error: errorMessage });
		await expect(response.result()).resolves.toMatchObject({ stopReason: "error" });
		expect(failures).toHaveLength(1);
		expect(failures[0]?.error).toBe(errorMessage);
	});
});
