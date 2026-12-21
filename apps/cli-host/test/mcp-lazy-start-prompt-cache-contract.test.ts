import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { type Api, type AssistantMessage, type AssistantMessageEvent, EventStream, type Model } from "@vetta/ai";
import type { CodingAgentRuntimeComposition } from "@vetta/coding-agent/composition";
import type { CodingAgentRuntimeModelSource } from "@vetta/coding-agent/host-services";
import {
	createMcpServerRuntimeToolSource,
	type McpClientHandle,
	type McpConfig,
	type McpConfigSource,
	type McpServerCatalog,
	type McpServerCatalogCache,
	type McpServerConfig,
	McpServerSupervisor,
	type McpTool,
	type RuntimeMcpClientFactory,
} from "@vetta/runtime-mcp";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createCodingAgentRuntimeComposition } from "./fixtures/runtime-composition.js";

/**
 * A lazily started MCP server must not change what the model is sent: the provider's prompt
 * cache covers the system prompt and the tools array byte for byte, so any difference after the
 * server starts would make every later call in the session pay for the whole prefix again.
 */
describe("MCP lazy start keeps the model request prefix stable", () => {
	const temporaryDirectories: string[] = [];
	const compositions: CodingAgentRuntimeComposition[] = [];
	const supervisors: McpServerSupervisor[] = [];

	beforeEach(async () => {
		const directory = await createTemporaryDirectory("lazy-mcp-home-");
		vi.stubEnv("VETTA_HOME", directory);
		vi.stubEnv("VETTA_CODING_AGENT_DIR", join(directory, "agent"));
		vi.stubEnv("USERPROFILE", directory);
	});

	afterEach(async () => {
		for (const composition of compositions.splice(0).reverse()) await composition.dispose();
		for (const supervisor of supervisors.splice(0)) await supervisor.shutdown();
		for (const directory of temporaryDirectories.splice(0).reverse()) {
			await rm(directory, { recursive: true, force: true });
		}
		vi.unstubAllEnvs();
	});

	it("sends the same system prompt and tools before and after a model tool call starts the server", async () => {
		const docsTools = [lookupTool(), tool("summarize"), tool("index")];
		const harness = await createHarness({ docsCached: docsTools, docsLive: docsTools, toolDisclosure: "full" });
		harness.respond(
			assistantMessage(
				[{ type: "toolCall", id: "call-1", name: "mcp_docs_lookup", arguments: { query: "cache" } }],
				"toolUse",
			),
			assistantMessage([{ type: "text", text: "looked up" }]),
			assistantMessage([{ type: "text", text: "second turn" }]),
		);
		const session = await harness.composition.createSession({ sessionId: "lazy-tool-call" });

		await session.prompt({ text: "look something up" });
		await session.prompt({ text: "and again" });

		expect(harness.clients.started("docs")).toBe(1);
		expect(harness.clients.calls("docs")).toEqual(["lookup"]);
		expect(harness.requests).toHaveLength(3);
		const [beforeStart, afterStartSameTurn, nextTurn] = harness.requests;
		expect(beforeStart?.tools.map(({ name }) => name)).toEqual(
			expect.arrayContaining(["mcp_docs_lookup", "mcp_docs_summarize", "mcp_docs_index", "mcp_notes_jot"]),
		);
		expect(afterStartSameTurn).toEqual(beforeStart);
		expect(nextTurn).toEqual(beforeStart);
		await session.dispose();
	});

	it("keeps the deferred index and the tool list stable when a tool call starts the server of a loaded tool", async () => {
		const docsTools = [lookupTool(), tool("summarize"), tool("index")];
		const harness = await createHarness({ docsCached: docsTools, docsLive: docsTools });
		harness.respond(
			assistantMessage(
				[{ type: "toolCall", id: "load-1", name: "tool_search", arguments: { query: "select:mcp_docs_lookup" } }],
				"toolUse",
			),
			assistantMessage(
				[
					{
						type: "toolCall",
						id: "call-1",
						name: "call_tool",
						arguments: { name: "mcp_docs_lookup", arguments: { query: "cache" } },
					},
				],
				"toolUse",
			),
			assistantMessage([{ type: "text", text: "looked up" }]),
			assistantMessage([{ type: "text", text: "second turn" }]),
		);
		const session = await harness.composition.createSession({ sessionId: "lazy-progressive-call" });

		await session.prompt({ text: "look something up" });
		await session.prompt({ text: "and again" });

		expect(harness.clients.started("docs")).toBe(1);
		expect(harness.clients.calls("docs")).toEqual(["lookup"]);
		expect(harness.requests).toHaveLength(4);
		const [beforeLoad, loadedBeforeStart, afterStartSameTurn, nextTurn] = harness.requests;
		expect(beforeLoad?.tools.map(({ name }) => name)).not.toContain("mcp_docs_lookup");
		expect(beforeLoad?.tools.at(-1)?.name).toBe("call_tool");
		expect(beforeLoad?.systemPrompt).toContain("## MCP docs\n- mcp_docs_index: Tool index");
		// Loading the tool and starting its server leave the whole prefix as it was.
		expect(loadedBeforeStart).toEqual(beforeLoad);
		expect(afterStartSameTurn).toEqual(beforeLoad);
		expect(nextTurn).toEqual(beforeLoad);
		await session.dispose();
	});

	it("keeps the deferred MCP index and tools stable when a server with many tools starts", async () => {
		const docsTools = Array.from({ length: 16 }, (_, index) => tool(`topic_${index}`));
		const harness = await createHarness({ docsCached: docsTools, docsLive: docsTools });
		harness.respond(
			assistantMessage([{ type: "text", text: "first" }]),
			assistantMessage([{ type: "text", text: "second" }]),
		);
		const session = await harness.composition.createSession({ sessionId: "lazy-deferred" });

		await session.prompt({ text: "before start" });
		await harness.startDocs();
		await session.prompt({ text: "after start" });

		expect(harness.clients.started("docs")).toBe(1);
		const [beforeStart, afterStart] = harness.requests;
		expect(beforeStart?.systemPrompt).toContain(
			"## MCP docs (16 tools)\nmcp_docs_topic_0, mcp_docs_topic_1, mcp_docs_topic_10",
		);
		expect(afterStart).toEqual(beforeStart);
		await session.dispose();
	});

	it("keeps the request stable when the live server lists the cached tools in another order", async () => {
		const docsTools = [lookupTool(), tool("summarize"), tool("index")];
		const harness = await createHarness({ docsCached: docsTools, docsLive: [...docsTools].reverse() });
		harness.respond(
			assistantMessage([{ type: "text", text: "first" }]),
			assistantMessage([{ type: "text", text: "second" }]),
		);
		const session = await harness.composition.createSession({ sessionId: "lazy-reordered" });

		await session.prompt({ text: "before start" });
		await harness.startDocs();
		await session.prompt({ text: "after start" });

		expect(harness.clients.started("docs")).toBe(1);
		const [beforeStart, afterStart] = harness.requests;
		expect(afterStart).toEqual(beforeStart);
		await session.dispose();
	});

	async function createHarness(options: {
		readonly docsCached: McpTool[];
		readonly docsLive: McpTool[];
		readonly toolDisclosure?: "full" | "progressive";
	}) {
		const conversations = await createTemporaryDirectory("lazy-mcp-conversations-");
		// `docs` comes first so a re-registration on start would move its tools behind `notes`.
		const servers: Record<string, McpServerConfig> = { docs: { command: "docs" }, notes: { command: "notes" } };
		const cache = new MemoryCatalogCache();
		cache.seed("docs", servers.docs as McpServerConfig, options.docsCached);
		const clients = new RecordingClientFactory({ docs: options.docsLive, notes: [tool("jot")] });
		const supervisor = new McpServerSupervisor({
			configSource: new StaticConfigSource(servers),
			clientFactory: clients.create,
			protocolVersion: "test",
			clientInfo: { name: "lazy-start-test", version: "1" },
			catalogCache: cache,
		});
		supervisors.push(supervisor);
		await supervisor.initialize();
		expect(supervisor.getServerBinding("docs")?.view.status).toBe("idle");
		expect(clients.started("docs")).toBe(0);

		const requests: RecordedRequest[] = [];
		const responses: AssistantMessage[] = [];
		const composition = await createCodingAgentRuntimeComposition({
			conversationDir: conversations,
			modelRegistry: modelRegistry(),
			initialModel: MODEL,
			initialThinkingLevel: "off",
			mcpSource: createMcpServerRuntimeToolSource(supervisor),
			...(options.toolDisclosure ? { toolDisclosure: options.toolDisclosure } : {}),
			streamFn: (_model, context) => {
				requests.push(
					JSON.parse(
						JSON.stringify({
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
			clients,
			requests,
			respond: (...messages: AssistantMessage[]) => responses.push(...messages),
			startDocs: async () => {
				const client = supervisor.getServerBinding("docs")?.client;
				if (!client) throw new Error("Missing docs binding");
				await client.listTools();
			},
		};
	}

	async function createTemporaryDirectory(prefix: string): Promise<string> {
		const directory = await mkdtemp(join(tmpdir(), prefix));
		temporaryDirectories.push(directory);
		return directory;
	}
});

interface RecordedRequest {
	readonly systemPrompt: string | undefined;
	readonly tools: Array<{ readonly name: string; readonly description: string; readonly parameters: unknown }>;
}

class StaticConfigSource implements McpConfigSource {
	constructor(private readonly servers: Record<string, McpServerConfig>) {}

	loadGlobal(): McpConfig | null {
		return { mcpServers: this.servers };
	}

	loadProject(): McpConfig | null {
		return null;
	}

	loadMerged(): McpConfig {
		return { mcpServers: this.servers };
	}

	getMergedSignature(): string {
		return "static";
	}

	getConfigPaths(): { readonly global: string; readonly project: string } {
		return { global: "global.json", project: "project.json" };
	}
}

class MemoryCatalogCache implements McpServerCatalogCache {
	private readonly entries = new Map<string, McpServerCatalog>();

	seed(name: string, config: McpServerConfig, tools: McpTool[]): void {
		this.entries.set(cacheKey(name, config), { tools, resources: [], savedAt: Date.now() });
	}

	async read(name: string, config: McpServerConfig): Promise<McpServerCatalog | undefined> {
		return this.entries.get(cacheKey(name, config));
	}

	async write(name: string, config: McpServerConfig, catalog: McpServerCatalog): Promise<void> {
		this.entries.set(cacheKey(name, config), catalog);
	}
}

class RecordingClientFactory {
	private readonly startedCount = new Map<string, number>();
	private readonly toolCalls = new Map<string, string[]>();

	constructor(private readonly liveTools: Readonly<Record<string, McpTool[]>>) {}

	readonly create: RuntimeMcpClientFactory = (name) => {
		const tools = this.liveTools[name] ?? [];
		const calls: string[] = [];
		this.toolCalls.set(name, calls);
		const client: McpClientHandle = {
			initialize: async () => {
				this.startedCount.set(name, (this.startedCount.get(name) ?? 0) + 1);
				return {
					protocolVersion: "test",
					serverInfo: { name, version: "1" },
					capabilities: { tools: {} },
				};
			},
			listTools: async () => ({ tools }),
			callTool: async (toolName) => {
				calls.push(toolName);
				return { content: [{ type: "text", text: `${name}:${toolName}` }] };
			},
			listResources: async () => ({ resources: [] }),
			readResource: async () => ({ contents: [] }),
			listPrompts: async () => ({ prompts: [] }),
			close: async () => {},
			getName: () => name,
			getPid: () => 1,
			isClientInitialized: () => true,
		};
		return client;
	};

	started(name: string): number {
		return this.startedCount.get(name) ?? 0;
	}

	calls(name: string): readonly string[] {
		return this.toolCalls.get(name) ?? [];
	}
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
		queueMicrotask(() => {
			if (message.stopReason === "error" || message.stopReason === "aborted") {
				this.push({ type: "error", reason: message.stopReason, error: message });
				return;
			}
			this.push({ type: "done", reason: message.stopReason, message });
		});
	}
}

function tool(name: string): McpTool {
	return { name, description: `Tool ${name}`, inputSchema: { type: "object", properties: {} } };
}

function lookupTool(): McpTool {
	return {
		name: "lookup",
		description: "Look up a value",
		inputSchema: { type: "object", properties: { query: { type: "string" } }, required: ["query"] },
	};
}

function cacheKey(name: string, config: McpServerConfig): string {
	return `${name}\0${JSON.stringify(config)}`;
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
