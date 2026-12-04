import { join } from "node:path";
import { getVettaHomePath } from "@vetta/action-rpc";
import { MCP_DEFAULT_PROTOCOL_VERSION, type McpClientHandle, type McpServerConfig } from "@vetta/runtime-mcp";
import { createMcpClient, FileMcpOAuthStateStore, McpOAuthProvider } from "@vetta/runtime-node/mcp";
import type { McpAvailableTool, McpReferenceableServer } from "../../preload/api-types/mcp.js";
import { ensureOpenMarketplaceManagedMcpRuntime } from "../abilities/open-marketplace/open-marketplace-mcp-runtime-host.js";
import {
	createSessionMcpConfigSource,
	listReferenceableMcpServers,
	loadBuiltinMcpServers,
} from "./mcp-reference-catalog.js";
import { readMcpConfig } from "./mcp-settings-service.js";

export interface McpToolsServiceOptions {
	/** `cwd` 决定读哪个项目的配置；缺省只看全局与内置。 */
	readonly loadServer: (name: string, cwd: string | undefined) => Promise<McpServerConfig | undefined>;
	readonly createClient: (name: string, config: McpServerConfig) => McpClientHandle;
}

/** Short-lived discovery connections never call tools or change enabled state. */
export class McpToolsService {
	private readonly pending = new Map<string, Promise<McpAvailableTool[]>>();
	constructor(private readonly options: McpToolsServiceOptions) {}

	list(name: string, cwd?: string): Promise<McpAvailableTool[]> {
		const key = `${cwd ?? ""}\0${name}`;
		const existing = this.pending.get(key);
		if (existing) return existing;
		const operation = this.discover(name, cwd).finally(() => this.pending.delete(key));
		this.pending.set(key, operation);
		return operation;
	}

	private async discover(name: string, cwd: string | undefined): Promise<McpAvailableTool[]> {
		const config = await this.options.loadServer(name, cwd);
		if (!config) throw new Error("MCP server not found");
		if (config.disabled) throw new Error("MCP server is disabled");
		const client = this.options.createClient(name, config);
		try {
			const initialized = await client.initialize({
				protocolVersion: MCP_DEFAULT_PROTOCOL_VERSION,
				capabilities: {},
				clientInfo: { name: "vetta-tools-preview", version: "1.0.0" },
			});
			if (!initialized.capabilities?.tools) return [];
			const tools = new Map<string, McpAvailableTool>();
			const cursors = new Set<string>();
			let cursor: string | undefined;
			do {
				const page = await client.listTools(cursor);
				for (const tool of page.tools) tools.set(tool.name, { name: tool.name, description: tool.description });
				cursor = page.nextCursor;
				if (cursor && cursors.has(cursor)) throw new Error("MCP tools pagination repeated a cursor");
				if (cursor) cursors.add(cursor);
			} while (cursor);
			return [...tools.values()];
		} finally {
			await client.close();
		}
	}
}

let service: McpToolsService | undefined;
export function getDesktopMcpToolsService(): McpToolsService {
	const agentDir = join(getVettaHomePath(), "agent");
	service ??= new McpToolsService({
		loadServer: async (name, cwd) => {
			await readMcpConfig();
			return (
				createSessionMcpConfigSource(agentDir, cwd).loadMerged().mcpServers[name] ??
				loadBuiltinMcpServers(agentDir)[name]
			);
		},
		createClient: (name, config) => {
			const store = new FileMcpOAuthStateStore({ authDirectory: join(agentDir, "mcp-auth") });
			const runtimeId =
				"managedRuntimeId" in config && typeof config.managedRuntimeId === "string"
					? config.managedRuntimeId
					: undefined;
			const resolved =
				config.type === "http" && runtimeId
					? {
							...config,
							resolveUrl: () => ensureOpenMarketplaceManagedMcpRuntime(runtimeId, config.managedRuntimeEnv),
						}
					: config;
			return createMcpClient(name, resolved, {
				timeout: config.startupTimeout ?? 10_000,
				httpAuthProviderFactory: ({ serverName, serverUrl, config: httpConfig }) =>
					store.hasTokens(serverName)
						? new McpOAuthProvider({
								serverName,
								serverUrl,
								redirectUri: store.load(serverName)?.redirectUri ?? "http://127.0.0.1/callback",
								onRedirect: () => undefined,
								store,
								clientName: "Vetta",
								clientId: httpConfig.oauthClientId,
							})
						: undefined,
			});
		},
	});
	return service;
}

export async function listDesktopReferenceableMcpServers(cwd: string | undefined): Promise<McpReferenceableServer[]> {
	const agentDir = join(getVettaHomePath(), "agent");
	await readMcpConfig();
	return listReferenceableMcpServers({
		source: createSessionMcpConfigSource(agentDir, cwd),
		builtinNames: Object.keys(loadBuiltinMcpServers(agentDir)),
	});
}
