import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { type Api, type AssistantMessage, type AssistantMessageEvent, EventStream, type Model } from "@vetta/ai";
import type { CodingAgentRuntimeComposition } from "@vetta/coding-agent/composition";
import type { CodingAgentPluginRuntimeSource, CodingAgentRuntimeModelSource } from "@vetta/coding-agent/host-services";
import { CODING_AGENT_PERMISSION_MODE_SET } from "@vetta/coding-agent/session-extensions";
import { createMcpServerRuntimeToolSource, type McpClientHandle, type McpTool } from "@vetta/runtime-mcp";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createCodingAgentRuntimeComposition } from "./fixtures/runtime-composition.js";

/**
 * Providers cache the tools array and the system prompt byte for byte. Loading a deferred tool may
 * only append to the tools array; the system prompt must never change, and identical setups must
 * produce identical bytes whatever order their tools were registered in.
 */
describe("progressive tool disclosure keeps the model request prefix stable", () => {
	const temporaryDirectories: string[] = [];
	const compositions: CodingAgentRuntimeComposition[] = [];

	beforeEach(async () => {
		const directory = await createTemporaryDirectory("tool-disclosure-home-");
		vi.stubEnv("VETTA_HOME", directory);
		vi.stubEnv("VETTA_CODING_AGENT_DIR", join(directory, "agent"));
		vi.stubEnv("USERPROFILE", directory);
	});

	afterEach(async () => {
		for (const composition of compositions.splice(0).reverse()) await composition.dispose();
		for (const directory of temporaryDirectories.splice(0).reverse()) {
			await rm(directory, { recursive: true, force: true });
		}
		vi.unstubAllEnvs();
	});

	it("appends a tool loaded by tool_search and keeps the system prompt byte-equal", async () => {
		const harness = await createHarness();
		harness.respond(
			toolCall("tool_search", { query: "select:mcp_docs_lookup" }),
			text("loaded"),
			text("second turn"),
		);
		const session = await harness.composition.createSession({ sessionId: "search-activation" });

		await session.prompt({ text: "load the docs lookup" });
		await session.prompt({ text: "and again" });

		const [first, loaded, nextTurn] = harness.requests;
		expect(harness.requests).toHaveLength(3);
		expect(first?.tools.map(({ name }) => name)).not.toContain("mcp_docs_lookup");
		expect(first?.systemPrompt).toContain("# Deferred tools");
		expect(loaded?.systemPrompt).toBe(first?.systemPrompt);
		expect(nextTurn?.systemPrompt).toBe(first?.systemPrompt);
		expect(loaded?.tools).toEqual([...(first?.tools ?? []), expect.objectContaining({ name: "mcp_docs_lookup" })]);
		expect(nextTurn?.tools).toEqual(loaded?.tools);
		await session.dispose();
	});

	it("appends loaded tools in the order each Session loaded them", async () => {
		const harness = await createHarness();
		harness.respond(
			toolCall("tool_search", { query: "select:mcp_docs_lookup" }),
			toolCall("tool_search", { query: "select:chart_render" }),
			text("a done"),
			toolCall("tool_search", { query: "select:chart_render" }),
			toolCall("tool_search", { query: "select:mcp_docs_lookup" }),
			text("b done"),
		);
		const sessionA = await harness.composition.createSession({ sessionId: "order-a" });
		const sessionB = await harness.composition.createSession({ sessionId: "order-b" });

		await sessionA.prompt({ text: "load docs then chart" });
		await sessionB.prompt({ text: "load chart then docs" });

		const toolNames = harness.requests.map(({ tools }) => tools.map(({ name }) => name));
		for (const [start, end] of [
			[0, 3],
			[3, 6],
		] as const) {
			for (let index = start + 1; index < end; index += 1) {
				expect(toolNames[index]?.slice(0, toolNames[index - 1]?.length)).toEqual(toolNames[index - 1]);
				expect(harness.requests[index]?.systemPrompt).toBe(harness.requests[start]?.systemPrompt);
			}
		}
		expect(toolNames[2]?.slice(-2)).toEqual(["mcp_docs_lookup", "chart_render"]);
		expect(toolNames[5]?.slice(-2)).toEqual(["chart_render", "mcp_docs_lookup"]);
		await sessionA.dispose();
		await sessionB.dispose();
	});

	it("restores loaded tools on resume so the first request after it equals the last one before", async () => {
		const harness = await createHarness();
		harness.respond(toolCall("tool_search", { query: "select:mcp_docs_lookup" }), text("loaded"), text("resumed"));
		const session = await harness.composition.createSession({ sessionId: "resume-loaded" });
		await session.prompt({ text: "load the docs lookup" });
		await session.dispose();

		const resumed = await harness.composition.resumeSession({ sessionId: "resume-loaded" });
		await resumed.prompt({ text: "after resume" });

		const [, lastBefore, firstAfter] = harness.requests;
		expect(lastBefore?.tools.map(({ name }) => name)).toContain("mcp_docs_lookup");
		expect(firstAfter?.tools).toEqual(lastBefore?.tools);
		expect(firstAfter?.systemPrompt).toBe(lastBefore?.systemPrompt);
		await resumed.dispose();
	});

	it("drops tools loaded on a branch the user edited away from", async () => {
		const harness = await createHarness();
		harness.respond(
			text("first"),
			toolCall("tool_search", { query: "select:mcp_docs_lookup" }),
			text("loaded"),
			text("edited"),
		);
		const session = await harness.composition.createSession({ sessionId: "branch-loaded" });
		await session.prompt({ text: "first" });
		await session.prompt({ text: "load the docs lookup" });
		const loadMessage = session
			.readHistory()
			.find(
				(entry) =>
					entry.type === "message" &&
					entry.message.role === "user" &&
					JSON.stringify(entry.message).includes("load the"),
			);
		if (loadMessage?.type !== "message" || !loadMessage.entryId) throw new Error("Expected the load message entry");

		await session.navigateForEdit(loadMessage.entryId);
		await session.prompt({ text: "do something else" });

		const [first, , loaded, edited] = harness.requests;
		expect(loaded?.tools.map(({ name }) => name)).toContain("mcp_docs_lookup");
		expect(edited?.tools).toEqual(first?.tools);
		await session.dispose();
	});

	it("keeps loaded tools through compaction", async () => {
		const harness = await createHarness({ compaction: true });
		harness.respond(
			toolCall("tool_search", { query: "select:mcp_docs_lookup" }),
			text("loaded".repeat(20)),
			text("after compaction"),
		);
		const session = await harness.composition.createSession({ sessionId: "compaction-loaded" });
		await session.prompt({ text: "load the docs lookup ".repeat(20) });
		await session.compact();
		await session.prompt({ text: "continue" });

		const [, loaded, afterCompaction] = harness.requests;
		expect(session.readHistory().some((entry) => entry.type === "compaction")).toBe(true);
		expect(afterCompaction?.tools).toEqual(loaded?.tools);
		expect(afterCompaction?.systemPrompt).toBe(loaded?.systemPrompt);
		await session.dispose();
	});

	it("starts a child Session with the tools its parent loaded", async () => {
		const harness = await createHarness({ subagents: true });
		harness.respond(
			toolCall("tool_search", { query: "select:spawn_agent,mcp_docs_lookup" }),
			toolCall("spawn_agent", {
				description: "Look something up",
				task_name: "lookup",
				message: "Use the docs lookup.",
				agent_type: "general",
			}),
			text("child done"),
			text("root done"),
			text("root handled"),
		);
		const session = await harness.composition.createSession({ sessionId: "parent-loaded" });

		await session.prompt({ text: "delegate the lookup" });
		await vi.waitFor(() =>
			expect(harness.requests.some(({ sessionId }) => sessionId !== "parent-loaded")).toBe(true),
		);

		const child = harness.requests.find(({ sessionId }) => sessionId !== "parent-loaded");
		const childTools = child?.tools.map(({ name }) => name) ?? [];
		expect(childTools.at(-1)).toBe("mcp_docs_lookup");
		// The child cannot delegate, so the inherited spawn_agent stays out of its request.
		expect(childTools).not.toContain("spawn_agent");
		await session.dispose();
	});

	it("loads a deferred tool the model calls by name without running it, then runs the retry", async () => {
		const harness = await createHarness();
		harness.respond(
			toolCall("mcp_docs_lookup", { q: "guessed" }),
			toolCall("mcp_docs_lookup", { query: "cache" }),
			text("looked up"),
		);
		const session = await harness.composition.createSession({ sessionId: "unlisted-call" });

		await session.prompt({ text: "look something up" });

		const [first, afterStub, afterRetry] = harness.requests;
		expect(harness.mcpCalls).toEqual(["docs:lookup"]);
		expect(afterStub?.toolResults.at(-1)).toMatchObject({ isError: true });
		expect(afterStub?.toolResults.at(-1)?.text).toContain(
			"mcp_docs_lookup was not loaded, so this call did not run. It is loaded now:\nLook up a value.\nInput schema:",
		);
		expect(first?.tools.map(({ name }) => name)).not.toContain("mcp_docs_lookup");
		expect(afterStub?.tools).toEqual([...(first?.tools ?? []), expect.objectContaining({ name: "mcp_docs_lookup" })]);
		expect(afterStub?.systemPrompt).toBe(first?.systemPrompt);
		expect(afterRetry?.toolResults.at(-1)).toMatchObject({ isError: false, text: "result" });
		await session.dispose();
	});

	it("keeps a tool hidden by plan mode unknown instead of loading it", async () => {
		const harness = await createHarness();
		harness.respond(toolCall("mcp_docs_lookup", { query: "cache" }), text("blocked"), text("after"));
		const session = await harness.composition.createSession({ sessionId: "plan-hidden" });
		await session.invokeExtension(CODING_AGENT_PERMISSION_MODE_SET, { permissionMode: "plan" });

		await session.prompt({ text: "look something up" });
		await session.prompt({ text: "again" });

		const [first, afterCall, nextTurn] = harness.requests;
		expect(harness.mcpCalls).toEqual([]);
		expect(afterCall?.toolResults.at(-1)).toMatchObject({ isError: true });
		expect(afterCall?.toolResults.at(-1)?.text).toContain("not found");
		expect(first?.systemPrompt).not.toContain("mcp_docs_lookup");
		expect(nextTurn?.tools).toEqual(first?.tools);
		await session.dispose();
	});

	it("renders identical request bytes whatever order plugins and MCP servers were registered in", async () => {
		const forward = await createHarness();
		const reversed = await createHarness({ reverseRegistration: true });
		forward.respond(text("forward"));
		reversed.respond(text("reversed"));
		const forwardSession = await forward.composition.createSession({ sessionId: "registration-order" });
		const reversedSession = await reversed.composition.createSession({ sessionId: "registration-order" });

		await forwardSession.prompt({ text: "hello" });
		await reversedSession.prompt({ text: "hello" });

		const index = (prompt: string | undefined) =>
			prompt?.slice(prompt.indexOf("# Deferred tools"), prompt.indexOf("\n\nGuidelines:"));
		expect(index(forward.requests[0]?.systemPrompt)).toContain(
			[
				"## Plugin chart-kit",
				"- chart_export: Export a chart.",
				"- chart_render(spec): Render a chart.",
				"## Plugin image-kit",
				"- image_generate(prompt): Generate an image.",
				"## MCP docs",
				"- mcp_docs_index: Index pages.",
				"- mcp_docs_lookup(query): Look up a value.",
				"## MCP notes",
				"- mcp_notes_jot(text): Append a note.",
			].join("\n"),
		);
		expect(index(reversed.requests[0]?.systemPrompt)).toBe(index(forward.requests[0]?.systemPrompt));
		expect(reversed.requests[0]?.tools).toEqual(forward.requests[0]?.tools);
		await forwardSession.dispose();
		await reversedSession.dispose();
	});

	async function createHarness(
		options: {
			readonly reverseRegistration?: boolean;
			readonly compaction?: boolean;
			readonly subagents?: boolean;
		} = {},
	) {
		const conversations = await createTemporaryDirectory("tool-disclosure-conversations-");
		const order = <T>(values: readonly T[]): T[] =>
			options.reverseRegistration ? [...values].reverse() : [...values];
		const mcpCalls: string[] = [];
		const servers = order([
			mcpServer(
				"docs",
				[mcpTool("lookup", "Look up a value.", ["query"]), mcpTool("index", "Index pages.")],
				mcpCalls,
			),
			mcpServer("notes", [mcpTool("jot", "Append a note.", ["text"])], mcpCalls),
		]);
		const pluginRuntime: CodingAgentPluginRuntimeSource = {
			readAgentPlugins: () => ({
				toolContributions: order([
					pluginTool("chart-kit", "chart_render", "Render a chart. Supports bar and line.", ["spec"]),
					pluginTool("chart-kit", "chart_export", "Export a chart."),
					pluginTool("image-kit", "image_generate", "Generate an image.", ["prompt"]),
				]),
			}),
			invokeTool: async () => ({ value: { text: "ok" }, effects: [] }),
		};
		const requests: RecordedRequest[] = [];
		const responses: AssistantMessage[] = [];
		const composition = await createCodingAgentRuntimeComposition({
			conversationDir: conversations,
			modelRegistry: modelRegistry(),
			initialModel: MODEL,
			initialThinkingLevel: "off",
			enableSubagents: options.subagents === true,
			...(options.compaction
				? {
						resolveCompactionSettings: () => ({
							enabled: true,
							reserveTokens: 20,
							minFreePercent: 20,
							keepRecentTokens: 1,
						}),
						generateCompaction: async (preparation: {
							readonly firstKeptEntryId: string;
							readonly tokensBefore: number;
						}) => ({
							summary: "summary",
							firstKeptEntryId: preparation.firstKeptEntryId,
							tokensBefore: preparation.tokensBefore,
						}),
					}
				: {}),
			createPluginRuntime: () => pluginRuntime,
			mcpSource: createMcpServerRuntimeToolSource({
				reloadIfChanged: async () => false,
				getReadyServerBindings: () => servers,
			}),
			streamFn: (_model, context, streamOptions) => {
				requests.push(
					JSON.parse(
						JSON.stringify({
							sessionId: streamOptions?.sessionId,
							toolResults: context.messages.flatMap((message) =>
								message.role === "toolResult"
									? [
											{
												isError: message.isError,
												text: message.content
													.map((part) => (part.type === "text" ? part.text : ""))
													.join(""),
											},
										]
									: [],
							),
							systemPrompt: context.systemPrompt,
							tools: (context.tools ?? []).map(({ name, description, parameters }) => ({
								name,
								description,
								parameters,
							})),
						}),
					) as RecordedRequest,
				);
				const response = responses.shift();
				if (!response) throw new Error("Missing recorded response");
				return new RecordedAssistantStream(response);
			},
		});
		compositions.push(composition);
		return {
			composition,
			requests,
			mcpCalls,
			respond: (...messages: AssistantMessage[]) => responses.push(...messages),
		};
	}

	async function createTemporaryDirectory(prefix: string): Promise<string> {
		const directory = await mkdtemp(join(tmpdir(), prefix));
		temporaryDirectories.push(directory);
		return directory;
	}
});

interface RecordedRequest {
	readonly sessionId?: string;
	readonly toolResults: Array<{ readonly isError: boolean; readonly text: string }>;
	readonly systemPrompt: string | undefined;
	readonly tools: Array<{ readonly name: string; readonly description: string; readonly parameters: unknown }>;
}

function pluginTool(pluginId: string, name: string, description: string, required: readonly string[] = []) {
	return {
		pluginId,
		id: name,
		name,
		description,
		parameters: {
			type: "object",
			properties: Object.fromEntries(required.map((field) => [field, { type: "string" }])),
			required: [...required],
		},
		handlerId: `${name}-handler`,
		scope_use: ["cli"],
	};
}

function mcpTool(name: string, description: string, required: readonly string[] = []): McpTool {
	return {
		name,
		description,
		inputSchema: {
			type: "object",
			properties: Object.fromEntries(required.map((field) => [field, { type: "string" }])),
			required: [...required],
		},
	};
}

function mcpServer(name: string, tools: readonly McpTool[], calls: string[]) {
	const client: McpClientHandle = {
		initialize: async () => ({ protocolVersion: "test", serverInfo: { name, version: "1" }, capabilities: {} }),
		listTools: async () => ({ tools: [...tools] }),
		callTool: async (toolName) => {
			calls.push(`${name}:${toolName}`);
			return { content: [{ type: "text", text: "result" }] };
		},
		listResources: async () => ({ resources: [] }),
		readResource: async () => ({ contents: [] }),
		listPrompts: async () => ({ prompts: [] }),
		close: async () => {},
		getName: () => name,
		getPid: () => undefined,
		isClientInitialized: () => true,
	};
	const view = { name, config: { command: name }, status: "ready" as const, tools, resources: [], generation: 1 };
	return { client, view, acquireLease: () => ({ client, view, release: async () => {} }) };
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
		queueMicrotask(() => this.push({ type: "done", reason: message.stopReason as "stop", message }));
	}
}

function toolCall(name: string, args: Record<string, unknown>): AssistantMessage {
	return assistantMessage(
		[{ type: "toolCall", id: `${name}-${JSON.stringify(args)}`, name, arguments: args }],
		"toolUse",
	);
}

function text(value: string): AssistantMessage {
	return assistantMessage([{ type: "text", text: value }]);
}

function assistantMessage(
	content: AssistantMessage["content"],
	stopReason: AssistantMessage["stopReason"] = "stop",
): AssistantMessage {
	return {
		role: "assistant",
		content,
		api: MODEL.api,
		provider: MODEL.provider,
		model: MODEL.id,
		usage: {
			input: 1,
			output: 1,
			cacheRead: 0,
			cacheWrite: 0,
			totalTokens: 2,
			cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 },
		},
		stopReason,
		timestamp: 2,
	};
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
