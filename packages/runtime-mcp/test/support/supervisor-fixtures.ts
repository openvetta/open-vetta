import {
	type McpClientHandle,
	type McpConfig,
	type McpConfigSource,
	type McpGetTaskParams,
	type McpGetTaskResult,
	type McpInitializeParams,
	type McpInitializeResult,
	type McpJsonObject,
	type McpResourceReadResult,
	type McpServerCatalog,
	type McpServerCatalogCache,
	type McpServerConfig,
	McpServerSupervisor,
	type McpServerSupervisorOptions,
	type McpTool,
	type McpToolCallResult,
	type RuntimeMcpClientFactory,
} from "../../src/index.js";

export class MutableConfigSource implements McpConfigSource {
	signature = "files-v1";
	loadError: Error | undefined;

	constructor(public servers: Record<string, McpServerConfig>) {}

	loadGlobal(): McpConfig | null {
		return null;
	}

	loadProject(): McpConfig | null {
		return { mcpServers: this.servers };
	}

	loadMerged(): McpConfig {
		if (this.loadError) throw this.loadError;
		return { mcpServers: this.servers };
	}

	getMergedSignature(): string {
		return this.signature;
	}

	getConfigPaths(): { readonly global: string; readonly project: string } {
		return { global: "global.json", project: "project.json" };
	}
}

export class FakeClientFactory {
	readonly initializeErrors = new Map<string, Error>();
	readonly toolListErrors = new Set<string>();
	readonly resourceListErrors = new Set<string>();
	/** Live tool list per server name; defaults to one `tool-<name>` tool. */
	readonly liveTools = new Map<string, McpTool[]>();
	/** Holds `initialize` of a server until the gate resolves. */
	readonly initializeGates = new Map<string, Promise<void>>();
	readonly clients: FakeClient[] = [];

	readonly create: RuntimeMcpClientFactory = (name) => {
		const client = new FakeClient(
			name,
			this.initializeErrors.get(name),
			this.toolListErrors.has(name),
			this.resourceListErrors.has(name),
			this.liveTools.get(name),
			this.initializeGates.get(name),
		);
		this.clients.push(client);
		return client;
	};

	created(name: string): FakeClient[] {
		return this.clients.filter((client) => client.name === name);
	}
}

export class FakeClient implements McpClientHandle {
	private initialized = false;
	closed = false;
	closeCount = 0;
	readonly calls: string[] = [];
	readonly taskWaits: string[] = [];

	constructor(
		readonly name: string,
		private readonly initializeError?: Error,
		private readonly toolListError = false,
		private readonly resourceListError = false,
		private readonly tools: McpTool[] = [toolNamed(`tool-${name}`)],
		private readonly initializeGate?: Promise<void>,
	) {}

	async initialize(_params: McpInitializeParams): Promise<McpInitializeResult> {
		await this.initializeGate;
		if (this.initializeError) throw this.initializeError;
		this.initialized = true;
		return {
			protocolVersion: "test",
			serverInfo: { name: this.name, version: "1" },
			capabilities: { tools: {}, resources: {} },
		};
	}

	async listTools() {
		if (this.toolListError) throw new Error("tool discovery failed");
		return { tools: this.tools };
	}

	async callTool(name: string, _args?: McpJsonObject): Promise<McpToolCallResult> {
		this.calls.push(name);
		return { content: [{ type: "text", text: `${this.name}:${name}` }] };
	}

	async listResources() {
		if (this.resourceListError) throw new Error("resource discovery failed");
		return { resources: [{ uri: `test://${this.name}`, name: this.name }] };
	}

	async readResource(_uri: string): Promise<McpResourceReadResult> {
		return { contents: [] };
	}

	async listPrompts() {
		return { prompts: [] };
	}

	async waitForTask(params: McpGetTaskParams): Promise<McpGetTaskResult> {
		this.taskWaits.push(params.taskId);
		return {
			resultType: "complete",
			taskId: params.taskId,
			status: "cancelled",
			createdAt: "2026-08-30T00:00:00.000Z",
			lastUpdatedAt: "2026-08-30T00:00:01.000Z",
			ttlMs: null,
		};
	}

	async close(): Promise<void> {
		this.closed = true;
		this.closeCount += 1;
	}

	getName(): string {
		return this.name;
	}

	getPid(): number | undefined {
		return 123;
	}

	isClientInitialized(): boolean {
		return this.initialized;
	}
}

export class MemoryCatalogCache implements McpServerCatalogCache {
	readonly writes: Array<{ name: string; config: McpServerConfig; catalog: McpServerCatalog }> = [];
	readError: Error | undefined;
	writeError: Error | undefined;
	private readonly entries = new Map<string, McpServerCatalog>();

	seed(name: string, config: McpServerConfig, catalog: Partial<McpServerCatalog> = {}): void {
		this.entries.set(key(name, config), {
			tools: [toolNamed(`tool-${name}`)],
			resources: [{ uri: `test://${name}`, name }],
			savedAt: Date.now(),
			...catalog,
		});
	}

	async read(name: string, config: McpServerConfig): Promise<McpServerCatalog | undefined> {
		if (this.readError) throw this.readError;
		return this.entries.get(key(name, config));
	}

	async write(name: string, config: McpServerConfig, catalog: McpServerCatalog): Promise<void> {
		if (this.writeError) throw this.writeError;
		this.writes.push({ name, config, catalog });
		this.entries.set(key(name, config), catalog);
	}
}

export function toolNamed(name: string, properties: Record<string, unknown> = {}): McpTool {
	return { name, inputSchema: { type: "object", properties } };
}

export function createSupervisor(
	source: McpConfigSource,
	clientFactory: RuntimeMcpClientFactory,
	options: Partial<McpServerSupervisorOptions> = {},
) {
	return new McpServerSupervisor({
		configSource: source,
		clientFactory,
		protocolVersion: "test",
		clientInfo: { name: "runtime-test", version: "1" },
		...options,
	});
}

export function stdio(command: string): McpServerConfig {
	return { command };
}

export function http(name: string): McpServerConfig {
	return { type: "http", url: `https://${name}.test/mcp` };
}

function key(name: string, config: McpServerConfig): string {
	return `${name}\0${JSON.stringify(config)}`;
}
