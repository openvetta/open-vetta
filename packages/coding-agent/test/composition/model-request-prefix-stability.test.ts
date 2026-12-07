import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
	type Api,
	type AssistantMessage,
	type AssistantMessageEvent,
	type Context,
	EventStream,
	type Message,
	type Model,
} from "@vetta/ai";
import { afterEach, describe, expect, it } from "vitest";
import type { CompactionSettings } from "../../src/compaction/index.js";
import type { CodingAgentRuntimeModelSource } from "../../src/public-api/host-services.js";
import { createCodingAgentRuntimeComposition } from "../fixtures/conversation-persistence.js";

/**
 * Provider prompt caches only hit when a request starts with the bytes of the previous one. Until a
 * compaction actually lands, every model request must extend the previous request unchanged.
 */
describe("model request prefix stability", () => {
	const cleanups: (() => Promise<void>)[] = [];

	afterEach(async () => {
		for (const cleanup of cleanups.splice(0).reverse()) await cleanup();
	});

	it("only appends to the previous request while the context stays below the compaction threshold", async () => {
		const requests = await recordRequests({
			settings: { enabled: true, keepRecentTokens: 1, reserveTokens: 1_000, minFreePercent: 10 },
			reportedInputTokens: 500,
		});

		expectAppendOnly(requests);
	});

	it("only appends to the previous request while an automatic compaction has not landed", async () => {
		const requests = await recordRequests({
			settings: { enabled: true, keepRecentTokens: 1_000_000, reserveTokens: 7_000, minFreePercent: 90 },
			reportedInputTokens: 5_000,
		});

		expectAppendOnly(requests);
	});

	it("asks for the automatic compaction summary as a continuation of the cached conversation", async () => {
		const requests = await recordRequests({
			// Threshold 3,000 tokens; the conversation, the request and a 4,000-token answer still fit in 8,000.
			settings: { enabled: true, keepRecentTokens: 0, reserveTokens: 5_000, minFreePercent: 90 },
			reportedInputTokens: 3_100,
			useDefaultCompaction: true,
			prompts: ["first task", "second task"],
		});

		const summaryRequestIndex = requests.findIndex(isSummaryRequest);
		const [firstTurn, summaryRequest, secondTurn] = requests;
		expect(summaryRequestIndex).toBe(1);
		expect(summaryRequest?.systemPrompt).toBe(firstTurn?.systemPrompt);
		expect(summaryRequest?.tools).toEqual(firstTurn?.tools);
		expect(summaryRequest?.messages.slice(0, firstTurn?.messages.length).map(withoutUsage)).toEqual(
			firstTurn?.messages.map(withoutUsage),
		);
		expect(JSON.stringify(secondTurn?.messages[0])).toContain("Ship the compaction fix");
	});

	async function recordRequests(options: {
		readonly settings: CompactionSettings;
		readonly reportedInputTokens: number;
		readonly useDefaultCompaction?: boolean;
		readonly prompts?: readonly string[];
	}): Promise<Context[]> {
		const conversationDir = await mkdtemp(join(tmpdir(), "request-prefix-"));
		cleanups.push(() => rm(conversationDir, { recursive: true, force: true }));
		const requests: Context[] = [];
		const composition = await createCodingAgentRuntimeComposition({
			conversationDir,
			modelRegistry: modelRegistry(),
			initialModel: MODEL,
			initialThinkingLevel: "off",
			activation: { mode: "explicit", toolNames: [] },
			resolveCompactionSettings: () => options.settings,
			...(options.useDefaultCompaction
				? {}
				: {
						generateCompaction: async () => {
							throw new Error("compaction is unavailable in this test");
						},
					}),
			streamFn: (_model, context) => {
				requests.push(structuredClone(context));
				const text = isSummaryRequest(context)
					? "<summary>## Primary Goal\nShip the compaction fix for the long-running task.\n\n## Next Steps\n1. Run the second task.</summary>"
					: `answer ${requests.length}`;
				return new RecordedAssistantStream(assistantMessage(text, options.reportedInputTokens));
			},
		});
		cleanups.push(() => composition.dispose());
		const session = await composition.createSession({ sessionId: "prefix", cwd: conversationDir });
		cleanups.push(() => session.dispose());
		for (const text of options.prompts ?? ["first task", "second task", "third task"]) {
			await expect(session.prompt({ text })).resolves.toMatchObject({ status: "completed" });
		}
		return requests;
	}
});

function expectAppendOnly(requests: readonly Context[]): void {
	expect(requests).toHaveLength(3);
	for (let index = 1; index < requests.length; index += 1) {
		const previous = requests[index - 1] as Context;
		const next = requests[index] as Context;
		expect(next.systemPrompt).toBe(previous.systemPrompt);
		expect(next.tools).toEqual(previous.tools);
		expect(next.messages.length).toBeGreaterThan(previous.messages.length);
		expect(next.messages.slice(0, previous.messages.length).map(withoutUsage)).toEqual(
			previous.messages.map(withoutUsage),
		);
	}
}

function isSummaryRequest(context: Context): boolean {
	return JSON.stringify(context.messages.at(-1)?.content).includes("CONTEXT COMPACTION REQUEST");
}

/** Usage is local accounting that providers never receive. */
function withoutUsage(message: Message): Message {
	if (message.role !== "assistant") return message;
	const { usage: _usage, ...rest } = message;
	return rest as Message;
}

class RecordedAssistantStream extends EventStream<AssistantMessageEvent, AssistantMessage> {
	constructor(message: AssistantMessage) {
		super(
			(event) => event.type === "done" || event.type === "error",
			(event) => {
				if (event.type === "done") return event.message;
				if (event.type === "error") return event.error;
				throw new Error("Unexpected assistant event");
			},
		);
		queueMicrotask(() => this.push({ type: "done", reason: "stop", message }));
	}
}

function modelRegistry(): CodingAgentRuntimeModelSource {
	return {
		refresh() {},
		getAvailable: () => [MODEL],
		find: (provider, modelId) => (provider === MODEL.provider && modelId === MODEL.id ? MODEL : undefined),
		getApiKey: async () => "test-key",
		setServerToken() {},
		loadRemoteModels: async () => undefined,
	};
}

function assistantMessage(text: string, inputTokens: number): AssistantMessage {
	return {
		role: "assistant",
		content: [{ type: "text", text }],
		api: MODEL.api,
		provider: MODEL.provider,
		model: MODEL.id,
		usage: {
			input: inputTokens,
			output: 10,
			cacheRead: 0,
			cacheWrite: 0,
			totalTokens: inputTokens + 10,
			cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 },
		},
		stopReason: "stop",
		timestamp: 2,
	};
}

const MODEL: Model<Api> = {
	id: "recorded-model",
	name: "Recorded Model",
	api: "openai-responses",
	provider: "test",
	baseUrl: "https://example.test",
	reasoning: true,
	input: ["text"],
	cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
	contextWindow: 8_000,
	maxTokens: 1_000,
};
