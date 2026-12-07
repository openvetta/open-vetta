import type { McpClientHandle } from "../client/index.js";
import type {
	McpCancelTaskParams,
	McpCancelTaskResult,
	McpGetTaskParams,
	McpGetTaskResult,
	McpInitializeParams,
	McpInitializeResult,
	McpJsonObject,
	McpPromptGetParams,
	McpPromptGetResult,
	McpPromptsListResult,
	McpRequestOptions,
	McpResourceReadResult,
	McpResourcesListResult,
	McpSubscriptionFilter,
	McpSubscriptionHandler,
	McpSubscriptionsListenResult,
	McpTaskWaitOptions,
	McpTool,
	McpToolCallResult,
	McpToolsListResult,
	McpUpdateTaskParams,
	McpUpdateTaskResult,
} from "../protocol/index.js";

/** How a tool the model was shown (from a cached catalog) differs from what the live server reports. */
export type McpToolDrift = { readonly kind: "removed" } | { readonly kind: "changed"; readonly current: McpTool };

/** A started client plus the drift between the published tool definitions and the live ones. */
export interface McpLazyActivation {
	readonly client: McpClientHandle;
	readonly drift: ReadonlyMap<string, McpToolDrift>;
}

/** The model called a tool using a definition that no longer matches the live server. */
export class McpToolCatalogChangedError extends Error {
	constructor(
		readonly serverName: string,
		readonly toolName: string,
		readonly drift: McpToolDrift,
	) {
		super(
			drift.kind === "removed"
				? `MCP tool '${toolName}' is no longer provided by server '${serverName}'; its tool definitions changed since they were listed. Do not call it again.`
				: `The definition of MCP tool '${toolName}' on server '${serverName}' changed since it was listed. Retry the call using the updated definition. Updated input schema: ${JSON.stringify(drift.current.inputSchema)}`,
		);
		this.name = "McpToolCatalogChangedError";
	}
}

/**
 * Stands in for a stdio client whose process has not been started. The first call starts it
 * (single-flight); later calls delegate to the real client, so the owning generation, and the
 * tools published from it, stay the same before and after activation.
 */
export class LazyMcpClient implements McpClientHandle {
	private active: McpClientHandle | undefined;
	private activation: Promise<McpClientHandle> | undefined;
	private drift = new Map<string, McpToolDrift>();
	private closed = false;

	constructor(
		private readonly serverName: string,
		private readonly activate: () => Promise<McpLazyActivation>,
	) {}

	initialize(_params: McpInitializeParams): Promise<McpInitializeResult> {
		return Promise.reject(new Error(`MCP server '${this.serverName}' is initialized by its supervisor on first use`));
	}

	async listTools(cursor?: string, options?: McpRequestOptions): Promise<McpToolsListResult> {
		return (await this.client()).listTools(cursor, options);
	}

	async callTool(name: string, args?: McpJsonObject, options?: McpRequestOptions): Promise<McpToolCallResult> {
		const client = await this.client();
		this.assertToolCurrent(name);
		return client.callTool(name, args, options);
	}

	async listResources(cursor?: string, options?: McpRequestOptions): Promise<McpResourcesListResult> {
		return (await this.client()).listResources(cursor, options);
	}

	async readResource(uri: string, options?: McpRequestOptions): Promise<McpResourceReadResult> {
		return (await this.client()).readResource(uri, options);
	}

	async listPrompts(cursor?: string, options?: McpRequestOptions): Promise<McpPromptsListResult> {
		return (await this.client()).listPrompts(cursor, options);
	}

	async getPrompt(params: McpPromptGetParams, options?: McpRequestOptions): Promise<McpPromptGetResult> {
		const client = await this.client();
		if (!client.getPrompt) throw unsupported("prompts/get");
		return client.getPrompt(params, options);
	}

	async getTask(params: McpGetTaskParams, options?: McpRequestOptions): Promise<McpGetTaskResult> {
		const client = await this.client();
		if (!client.getTask) throw unsupported("tasks/get");
		return client.getTask(params, options);
	}

	async updateTask(params: McpUpdateTaskParams, options?: McpRequestOptions): Promise<McpUpdateTaskResult> {
		const client = await this.client();
		if (!client.updateTask) throw unsupported("tasks/update");
		return client.updateTask(params, options);
	}

	async cancelTask(params: McpCancelTaskParams, options?: McpRequestOptions): Promise<McpCancelTaskResult> {
		const client = await this.client();
		if (!client.cancelTask) throw unsupported("tasks/cancel");
		return client.cancelTask(params, options);
	}

	async waitForTask(params: McpGetTaskParams, options?: McpTaskWaitOptions): Promise<McpGetTaskResult> {
		const client = await this.client();
		if (!client.waitForTask) throw unsupported("task waiting");
		return client.waitForTask(params, options);
	}

	async listenSubscriptions(
		filter: McpSubscriptionFilter,
		onNotification: McpSubscriptionHandler,
		options?: McpRequestOptions,
	): Promise<McpSubscriptionsListenResult> {
		const client = await this.client();
		if (!client.listenSubscriptions) throw unsupported("subscriptions");
		return client.listenSubscriptions(filter, onNotification, options);
	}

	/** Never starts the process. A start already in flight is awaited so its client is closed on arrival. */
	async close(): Promise<void> {
		this.closed = true;
		await this.activation?.catch(() => undefined);
		const active = this.active;
		this.active = undefined;
		await active?.close();
	}

	getName(): string {
		return this.serverName;
	}

	getPid(): number | undefined {
		return this.active?.getPid();
	}

	isClientInitialized(): boolean {
		return this.active?.isClientInitialized() ?? false;
	}

	private client(): Promise<McpClientHandle> {
		if (this.closed) return Promise.reject(new Error(`MCP server connection is closed: ${this.serverName}`));
		if (this.active) return Promise.resolve(this.active);
		// A failed start leaves no memo behind so the next call retries it.
		this.activation ??= this.start().finally(() => {
			this.activation = undefined;
		});
		return this.activation;
	}

	private async start(): Promise<McpClientHandle> {
		const { client, drift } = await this.activate();
		if (this.closed) {
			await client.close().catch(() => undefined);
			throw new Error(`MCP server connection is closed: ${this.serverName}`);
		}
		this.active = client;
		this.drift = new Map(drift);
		return client;
	}

	/** A removed tool stays rejected. A changed one is rejected once so the retry carries the new definition. */
	private assertToolCurrent(toolName: string): void {
		const drift = this.drift.get(toolName);
		if (!drift) return;
		if (drift.kind === "changed") this.drift.delete(toolName);
		throw new McpToolCatalogChangedError(this.serverName, toolName, drift);
	}
}

function unsupported(feature: string): Error {
	return new Error(`MCP server does not support ${feature}`);
}
