import type { McpRuntimeToolDescriptor } from "@vetta/runtime-mcp";
import type { ToolOrigin } from "./contracts.js";

const BUILTIN_ORIGIN: ToolOrigin = Object.freeze({ kind: "builtin" });

/** Origin of a tool name, given the MCP tools the Session can currently see. */
export function resolveToolOrigin(mcpCatalog: readonly McpRuntimeToolDescriptor[], toolName: string): ToolOrigin {
	const mcpTool = mcpCatalog.find(({ name }) => name === toolName);
	if (mcpTool) return { kind: "mcp", server: mcpTool.serverName ?? mcpServerFromName(toolName) };
	return BUILTIN_ORIGIN;
}

function mcpServerFromName(toolName: string): string {
	return /^mcp_([^_]+)_/.exec(toolName)?.[1] ?? "other";
}
