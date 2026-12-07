import type { McpRuntimeToolDescriptor } from "./runtime-tool-synchronizer.js";

export interface RenderMcpToolsPromptSectionOptions {
	readonly markdown?: boolean;
}

/** The MCP section for tools sent in full; deferred MCP tools appear in the host's tool index instead. */
export function renderMcpToolsPromptSection(
	tools: readonly McpRuntimeToolDescriptor[],
	options: RenderMcpToolsPromptSectionOptions = {},
): string {
	if (tools.length === 0) return "";
	const markdown = options.markdown === true;
	const toolsList = tools
		.map((tool) =>
			markdown
				? `- **${tool.name}**: ${firstLine(tool.description)}`
				: `- ${tool.name}: ${firstLine(tool.description)}`,
		)
		.join("\n");
	const header = markdown
		? "# MCP (Model Context Protocol) Tools\n\nThe following MCP tools are available from external servers:"
		: "MCP (Model Context Protocol) tools:";
	return `${header}

${toolsList}

**MCP tool usage**: tool names are prefixed with "mcp_[servername]_" (e.g., mcp_filesystem_list_directory). When the user explicitly asks to use a specific MCP server or tool (e.g. "use filesystem MCP to list files"), you MUST use the corresponding MCP tool instead of a built-in equivalent.`;
}

function firstLine(text: string): string {
	const line = text.split("\n", 1)[0]?.trim() ?? "";
	return line.length > 200 ? `${line.slice(0, 200)}…` : line;
}
