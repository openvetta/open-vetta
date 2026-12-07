import type { McpResource, McpServerConfig, McpServerInfo, McpTool } from "../protocol/index.js";

/** What a stdio server advertised the last time it was started. */
export interface McpServerCatalog {
	readonly tools: readonly McpTool[];
	readonly resources: readonly McpResource[];
	readonly serverInfo?: McpServerInfo;
	/** Epoch milliseconds of the start that produced this catalog. */
	readonly savedAt: number;
}

/**
 * Persistent catalog store keyed by the exact server config. A config change must miss;
 * implementations must not write the config itself since `env` and `args` may hold secrets.
 */
export interface McpServerCatalogCache {
	read(name: string, config: McpServerConfig): Promise<McpServerCatalog | undefined>;
	write(name: string, config: McpServerConfig, catalog: McpServerCatalog): Promise<void>;
}

export const DEFAULT_MCP_CATALOG_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;
