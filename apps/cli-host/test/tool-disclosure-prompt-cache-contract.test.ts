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
 * Providers cache the tools array and the system prompt byte for byte. Loading a deferred tool must
 * change neither: the tool's definition goes into the history, and the model calls it through
 * `call_tool`. These tests read the requests as the provider receives them, `call_tool` included.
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

	it("keeps tools and system prompt byte-equal when tool_search loads a tool, and announces it in the result", async () => {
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
		expect(names(first)).not.toContain("mcp_docs_lookup");
		expect(names(first).at(-1)).toBe("call_tool");
		expect(first?.systemPrompt).toContain("# Deferred tools");
		expect(JSON.stringify(loaded?.tools)).toBe(JSON.stringify(first?.tools));
		expect(JSON.stringify(nextTurn?.tools)).toBe(JSON.stringify(first?.tools));
		expect(loaded?.systemPrompt).toBe(first?.systemPrompt);
		expect(nextTurn?.systemPrompt).toBe(first?.systemPrompt);

		const announcement = loaded?.toolResults.at(-1)?.text ?? "";
		expect(announcement).toContain("Loaded 1 tool(s); their definitions follow. Call each one through call_tool");
		expect(announcement).toContain("## mcp_docs_lookup\nLook up a value.\nInput schema: ");
		expect(announcement).toContain('"query"');
		// The next request only appends to the history.
		expect(nextTurn?.messages.slice(0, loaded?.messages.length)).toEqual(loaded?.messages);
		await session.dispose();
	});

	it("runs a loaded tool the model calls through call_tool, records the real name and replays call_tool unchanged", async () => {
		const harness = await createHarness();
		const viaProxy = toolCall("call_tool", { name: "mcp_docs_lookup", arguments: { query: "cache" } });
		harness.respond(
			toolCall("tool_search", { query: "select:mcp_docs_lookup" }),
			viaProxy,
			text("looked up"),
			text("next turn"),
		);
		const session = await harness.composition.createSession({ sessionId: "proxied-call" });

		await session.prompt({ text: "look it up" });
		await session.prompt({ text: "once more" });

		const [first, loaded, afterCall, nextTurn] = harness.requests;
		expect(harness.mcpCalls).toEqual(["docs:lookup"]);
		expect(afterCall?.toolResults.at(-1)).toMatchObject({ isError: false, text: "result", toolName: "call_tool" });
		for (const request of [loaded, afterCall, nextTurn]) {
			expect(JSON.stringify(request?.tools)).toBe(JSON.stringify(first?.tools));
			expect(request?.systemPrompt).toBe(first?.systemPrompt);
		}
		// The model sees exactly what it said: call_tool with the tool's name inside, and no marker.
		const replayed = afterCall?.messages.flatMap((message) =>
			message.role === "assistant"
				? message.content.filter((part) => part.type === "toolCall" && part.name === "call_tool")
				: [],
		);
		expect(replayed).toEqual(viaProxy.content);
		expect(nextTurn?.messages.slice(0, afterCall?.messages.length)).toEqual(afterCall?.messages);

		// Everything else sees the real tool.
		const recorded = session
			.readHistory()
			.flatMap((entry) =>
				entry.type === "message" && entry.message.role === "assistant" ? entry.message.content : [],
			)
			.filter((part) => part.type === "toolCall" && part.name !== "tool_search");
		expect(recorded).toEqual([
			expect.objectContaining({ name: "mcp_docs_lookup", arguments: { query: "cache" }, proxied: true }),
		]);
		await session.dispose();
	});

	it("answers a call_tool it cannot decode with how to call a loaded tool, and runs nothing", async () => {
		const harness = await createHarness();
		harness.respond(toolCall("call_tool", { arguments: { query: "cache" } }), text("sorry"));
		const session = await harness.composition.createSession({ sessionId: "undecodable-call" });

		await session.prompt({ text: "look it up" });

		const [first, afterCall] = harness.requests;
		expect(harness.mcpCalls).toEqual([]);
		expect(afterCall?.toolResults.at(-1)).toMatchObject({ isError: true });
		expect(afterCall?.toolResults.at(-1)?.text).toContain("call_tool did not run");
		expect(JSON.stringify(afterCall?.tools)).toBe(JSON.stringify(first?.tools));
		await session.dispose();
	});

	it("keeps tools byte-equal in the order each Session loads them and announces them in that order", async () => {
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

		const [a0, a1, a2, b0, b1, b2] = harness.requests;
		for (const request of [a1, a2]) expect(JSON.stringify(request?.tools)).toBe(JSON.stringify(a0?.tools));
		for (const request of [b1, b2]) expect(JSON.stringify(request?.tools)).toBe(JSON.stringify(b0?.tools));
		expect(JSON.stringify(b0?.tools)).toBe(JSON.stringify(a0?.tools));
		expect(a1?.toolResults.at(-1)?.text).toContain("## mcp_docs_lookup");
		expect(a2?.toolResults.at(-1)?.text).toContain("## chart_render");
		expect(b1?.toolResults.at(-1)?.text).toContain("## chart_render");
		expect(b2?.toolResults.at(-1)?.text).toContain("## mcp_docs_lookup");
		await sessionA.dispose();
		await sessionB.dispose();
	});

	it("restores loaded tools on resume so the first request after it equals the last one before", async () => {
		const harness = await createHarness();
		harness.respond(
			toolCall("tool_search", { query: "select:mcp_docs_lookup" }),
			text("loaded"),
			toolCall("call_tool", { name: "mcp_docs_lookup", arguments: { query: "after resume" } }),
			text("resumed"),
		);
		const session = await harness.composition.createSession({ sessionId: "resume-loaded" });
		await session.prompt({ text: "load the docs lookup" });
		await session.dispose();

		const resumed = await harness.composition.resumeSession({ sessionId: "resume-loaded" });
		await resumed.prompt({ text: "after resume" });

		const [first, lastBefore, firstAfter] = harness.requests;
		expect(JSON.stringify(firstAfter?.tools)).toBe(JSON.stringify(lastBefore?.tools));
		expect(JSON.stringify(firstAfter?.tools)).toBe(JSON.stringify(first?.tools));
		expect(firstAfter?.systemPrompt).toBe(lastBefore?.systemPrompt);
		expect(firstAfter?.messages.slice(0, lastBefore?.messages.length)).toEqual(lastBefore?.messages);
		// The resumed Session still runs the tool its predecessor loaded.
		expect(harness.mcpCalls).toEqual(["docs:lookup"]);
		await resumed.dispose();
	});

	it("drops tools loaded on a branch the user edited away from", async () => {
		const harness = await createHarness();
		harness.respond(
			text("first"),
			toolCall("tool_search", { query: "select:mcp_docs_lookup" }),
			text("loaded"),
			toolCall("call_tool", { name: "mcp_docs_lookup", arguments: { query: "cache" } }),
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

		const [first, , loaded, edited, afterEdit] = harness.requests;
		expect(loaded?.toolResults.at(-1)?.text).toContain("## mcp_docs_lookup");
		expect(JSON.stringify(edited?.tools)).toBe(JSON.stringify(first?.tools));
		expect(edited?.toolResults).toEqual([]);
		// The edited branch never loaded it: the call loads it instead of running it.
		expect(harness.mcpCalls).toEqual([]);
		expect(afterEdit?.toolResults.at(-1)).toMatchObject({ isError: true });
		expect(afterEdit?.toolResults.at(-1)?.text).toContain("mcp_docs_lookup was not loaded, so this call did not run");
		await session.dispose();
	});

	it("folds tools loaded before a compaction into the tool list, then keeps the next window's loads out of it", async () => {
		const harness = await createHarness({ compaction: true });
		harness.respond(
			toolCall("tool_search", { query: "select:mcp_docs_lookup" }),
			text("loaded".repeat(20)),
			toolCall("mcp_docs_lookup", { query: "cache" }),
			toolCall("tool_search", { query: "select:chart_render" }),
			text("after compaction"),
		);
		const session = await harness.composition.createSession({ sessionId: "compaction-loaded" });
		await session.prompt({ text: "load the docs lookup ".repeat(20) });
		await session.compact();
		await session.prompt({ text: "continue" });

		const [first, loaded, afterCompaction, afterCall, afterSecondLoad] = harness.requests;
		expect(session.readHistory().some((entry) => entry.type === "compaction")).toBe(true);
		expect(JSON.stringify(loaded?.tools)).toBe(JSON.stringify(first?.tools));
		// The compaction rewrote the prefix anyway, so the loaded tool now sits in the tool list.
		expect(names(afterCompaction)).toEqual([...names(first).slice(0, -1), "mcp_docs_lookup", "call_tool"]);
		expect(afterCompaction?.tools.find((tool) => tool.name === "mcp_docs_lookup")).toMatchObject({
			description: "Look up a value.",
		});
		expect(afterCompaction?.systemPrompt).toBe(first?.systemPrompt);
		expect(harness.mcpCalls).toEqual(["docs:lookup"]);
		// A tool loaded in the new window is late again: the request does not change.
		expect(JSON.stringify(afterCall?.tools)).toBe(JSON.stringify(afterCompaction?.tools));
		expect(JSON.stringify(afterSecondLoad?.tools)).toBe(JSON.stringify(afterCompaction?.tools));
		expect(afterSecondLoad?.systemPrompt).toBe(afterCompaction?.systemPrompt);
		expect(afterSecondLoad?.toolResults.at(-1)?.text).toContain("## chart_render");
		await session.dispose();
	});

	it("starts a child Session with the tools its parent loaded already in its tool list", async () => {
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

		const parent = harness.requests.find(({ sessionId }) => sessionId === "parent-loaded");
		const child = harness.requests.find(({ sessionId }) => sessionId !== "parent-loaded");
		// The parent's tools did not move when it loaded them.
		expect(names(parent)).not.toContain("mcp_docs_lookup");
		expect(names(parent)).not.toContain("spawn_agent");
		// The child's first request already lists what the parent loaded, and calls it directly.
		expect(names(child).slice(-2)).toEqual(["mcp_docs_lookup", "call_tool"]);
		// The child cannot delegate, so the inherited spawn_agent stays out of its request.
		expect(names(child)).not.toContain("spawn_agent");
		await session.dispose();
	});

	it("loads a deferred tool the model calls by name without running it, then runs the retry through call_tool", async () => {
		const harness = await createHarness();
		harness.respond(
			toolCall("mcp_docs_lookup", { q: "guessed" }),
			toolCall("call_tool", { name: "mcp_docs_lookup", arguments: { query: "cache" } }),
			text("looked up"),
		);
		const session = await harness.composition.createSession({ sessionId: "unlisted-call" });

		await session.prompt({ text: "look something up" });

		const [first, afterStub, afterRetry] = harness.requests;
		expect(harness.mcpCalls).toEqual(["docs:lookup"]);
		expect(afterStub?.toolResults.at(-1)).toMatchObject({ isError: true });
		const stub = afterStub?.toolResults.at(-1)?.text ?? "";
		expect(stub).toContain(
			"mcp_docs_lookup was not loaded, so this call did not run. It is loaded now; its definition follows.",
		);
		expect(stub).toContain("through call_tool");
		expect(stub).toContain("## mcp_docs_lookup\nLook up a value.\nInput schema: ");
		expect(names(first)).not.toContain("mcp_docs_lookup");
		expect(JSON.stringify(afterStub?.tools)).toBe(JSON.stringify(first?.tools));
		expect(JSON.stringify(afterRetry?.tools)).toBe(JSON.stringify(first?.tools));
		expect(afterStub?.systemPrompt).toBe(first?.systemPrompt);
		expect(afterRetry?.toolResults.at(-1)).toMatchObject({ isError: false, text: "result" });
		await session.dispose();
	});

	it("runs a loaded tool the model calls by its own name instead of through call_tool", async () => {
		const harness = await createHarness();
		harness.respond(
			toolCall("tool_search", { query: "select:mcp_docs_lookup" }),
			toolCall("mcp_docs_lookup", { query: "cache" }),
			text("looked up"),
		);
		const session = await harness.composition.createSession({ sessionId: "direct-late-call" });

		await session.prompt({ text: "look something up" });

		expect(harness.mcpCalls).toEqual(["docs:lookup"]);
		expect(harness.requests[2]?.toolResults.at(-1)).toMatchObject({ isError: false, text: "result" });
		await session.dispose();
	});

	it("keeps a tool hidden by plan mode unknown instead of loading it", async () => {
		const harness = await createHarness();
		harness.respond(
			toolCall("mcp_docs_lookup", { query: "cache" }),
			text("blocked"),
			toolCall("call_tool", { name: "mcp_docs_lookup", arguments: { query: "cache" } }),
			text("blocked again"),
		);
		const session = await harness.composition.createSession({ sessionId: "plan-hidden" });
		await session.invokeExtension(CODING_AGENT_PERMISSION_MODE_SET, { permissionMode: "plan" });

		await session.prompt({ text: "look something up" });
		await session.prompt({ text: "again" });

		const [first, afterCall, , afterProxy] = harness.requests;
		expect(harness.mcpCalls).toEqual([]);
		expect(afterCall?.toolResults.at(-1)).toMatchObject({ isError: true });
		expect(afterCall?.toolResults.at(-1)?.text).toContain("not found");
		expect(afterProxy?.toolResults.at(-1)?.text).toContain("not found");
		expect(first?.systemPrompt).not.toContain("mcp_docs_lookup");
		expect(JSON.stringify(afterProxy?.tools)).toBe(JSON.stringify(first?.tools));
		await session.dispose();
	});

	it("sends every tool in full, without call_tool or announcements, when on-demand loading is off", async () => {
		const harness = await createHarness({ toolDisclosure: "full" });
		harness.respond(toolCall("mcp_docs_lookup", { query: "cache" }), text("looked up"));
		const session = await harness.composition.createSession({ sessionId: "full-mode" });

		await session.prompt({ text: "look something up" });

		const [first, afterCall] = harness.requests;
		expect(names(first)).toEqual(expect.arrayContaining(["mcp_docs_lookup", "chart_render"]));
		expect(names(first)).not.toContain("call_tool");
		expect(names(first)).not.toContain("tool_search");
		expect(first?.systemPrompt).not.toContain("# Deferred tools");
		expect(harness.mcpCalls).toEqual(["docs:lookup"]);
		expect(afterCall?.toolResults.at(-1)).toMatchObject({ isError: false, text: "result" });
		expect(JSON.stringify(afterCall?.tools)).toBe(JSON.stringify(first?.tools));
		expect(JSON.stringify(afterCall?.messages)).not.toContain("call_tool");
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
			readonly toolDisclosure?: "full" | "progressive";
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
			...(options.toolDisclosure ? { toolDisclosure: options.toolDisclosure } : {}),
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
							messages: context.messages,
							toolResults: context.messages.flatMap((message) =>
								message.role === "toolResult"
									? [
											{
												toolName: message.toolName,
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
	readonly messages: Array<{
		readonly role: string;
		readonly content: Array<{ readonly type: string; readonly name?: string }>;
	}>;
	readonly toolResults: Array<{ readonly toolName: string; readonly isError: boolean; readonly text: string }>;
	readonly systemPrompt: string | undefined;
	readonly tools: Array<{ readonly name: string; readonly description: string; readonly parameters: unknown }>;
}

function names(request: RecordedRequest | undefined): string[] {
	return request?.tools.map(({ name }) => name) ?? [];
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
