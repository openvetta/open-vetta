import type { McpRuntimeToolDescriptor } from "@vetta/runtime-mcp";
import type { ToolOrigin } from "./contracts.js";

const BUILTIN_ORIGIN: ToolOrigin = Object.freeze({ kind: "builtin" });
const SESSION_ORIGIN: ToolOrigin = Object.freeze({ kind: "session" });
const EXTENSION_ORIGIN: ToolOrigin = Object.freeze({ kind: "extension" });

export interface ToolOriginSources {
	/** Tools the host injected for this Session only. */
	readonly sessionToolNames: ReadonlySet<string>;
	readonly mcpCatalog: readonly McpRuntimeToolDescriptor[];
	readonly pluginTools: readonly { readonly name: string; readonly pluginId: string }[];
	readonly isExtensionTool: (name: string) => boolean;
}

/**
 * Resolves names in the same precedence the tool surface uses: Session tools, then MCP and extension
 * tools (which a plugin tool of the same name cannot replace), then plugin tools, then built-ins.
 * A child Session sees inherited MCP tools without their catalog, so the `mcp_<server>_` name marks them.
 */
export function createToolOriginResolver(sources: ToolOriginSources): (name: string) => ToolOrigin {
	const mcpServers = new Map(sources.mcpCatalog.map(({ name, serverName }) => [name, serverName]));
	const pluginIds = new Map(sources.pluginTools.map(({ name, pluginId }) => [name, pluginId]));
	return (name) => {
		if (sources.sessionToolNames.has(name)) return SESSION_ORIGIN;
		if (mcpServers.has(name)) return { kind: "mcp", server: mcpServers.get(name) ?? mcpServerFromName(name) };
		if (sources.isExtensionTool(name)) return EXTENSION_ORIGIN;
		const pluginId = pluginIds.get(name);
		if (pluginId !== undefined) return { kind: "plugin", pluginId };
		if (name.startsWith("mcp_")) return { kind: "mcp", server: mcpServerFromName(name) };
		return BUILTIN_ORIGIN;
	};
}

function mcpServerFromName(toolName: string): string {
	return /^mcp_([^_]+)_/.exec(toolName)?.[1] ?? "other";
}
