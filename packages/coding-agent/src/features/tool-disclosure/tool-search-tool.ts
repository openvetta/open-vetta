import { type Static, Type } from "@sinclair/typebox";
import type { RuntimeToolDefinition } from "@vetta/runtime-core/kernel";
import type { ToolIndexEntry } from "../../tool-policy/disclosure/contracts.js";
import { TOOL_SEARCH_TOOL_NAME } from "../../tool-policy/disclosure/partition.js";
import { scoreToolIndex } from "../../tool-policy/disclosure/tool-search-scoring.js";

const toolSearchSchema = Type.Object({
	description: Type.Optional(
		Type.String({
			description: "Brief user-facing reason for this tool call (max 100 chars).",
			maxLength: 100,
		}),
	),
	query: Type.String({
		description:
			"Space-separated keywords matched (case-insensitive) against MCP tool names, server names, and descriptions.",
	}),
	max_results: Type.Optional(
		Type.Number({ description: "Maximum number of tools to activate in this call (default 5, max 10)." }),
	),
});

export type ToolSearchInput = Static<typeof toolSearchSchema>;

export interface ToolSearchDetails {
	readonly query: string;
	readonly activated: readonly { readonly name: string; readonly description: string }[];
	readonly alreadyActive: readonly string[];
	readonly totalDeferred: number;
}

export const TOOL_SEARCH_DESCRIPTION = `Search the deferred MCP tool index by keyword and activate matching tools.

When many MCP tools are configured, most are not loaded into your tool list up front — only an index of names and one-line descriptions appears in the system prompt. Call this tool with keywords (tool name fragments, server name, or capability words like "page", "database", "issue") to activate the best matches; their full schemas become callable on the next model step in the same turn.

Guidance:
- Prefer keywords copied from the MCP tool index in the system prompt.
- When the user names a specific MCP server or tool, search for that name.
- Activation persists for the rest of the session; there is no need to re-search for tools already activated.
- If nothing matches, make at most one broader retry using terms from the index. Then stop; do not loop or guess tool names.`;

/** The loader for deferred tools; it searches only the index it was built with. */
export function createToolSearchTool(options: {
	readonly index: readonly ToolIndexEntry[];
	readonly activate: (toolNames: readonly string[], query: string) => readonly string[];
}): RuntimeToolDefinition<ToolSearchInput> {
	return {
		name: TOOL_SEARCH_TOOL_NAME,
		label: "Tool Search",
		description: TOOL_SEARCH_DESCRIPTION,
		inputSchema: toolSearchSchema,
		async execute(request) {
			const input = request.input;
			const maxResults = Math.min(Math.max(1, Math.floor(input.max_results ?? 5)), 10);
			const matches = scoreToolIndex(input.query, options.index).slice(0, maxResults);
			const added = new Set(
				options.activate(
					matches.map(({ name }) => name),
					input.query,
				),
			);
			const activated = matches
				.filter(({ name }) => added.has(name))
				.map(({ name, description }) => ({ name, description }));
			const alreadyActive = matches.filter(({ name }) => !added.has(name)).map(({ name }) => name);
			const lines: string[] = [];
			if (activated.length > 0) {
				lines.push(`Activated ${activated.length} MCP tool(s) — callable from now on:`);
				for (const tool of activated) lines.push(`- ${tool.name}: ${tool.description}`);
			}
			if (alreadyActive.length > 0) lines.push(`Already active: ${alreadyActive.join(", ")}`);
			if (activated.length === 0 && alreadyActive.length === 0) {
				lines.push(
					`No MCP tools matched "${input.query}" (${options.index.length} deferred tool(s) indexed). ` +
						"Try different keywords taken from the MCP tool list in the system prompt.",
				);
			}
			return {
				content: [{ type: "text", text: lines.join("\n") }],
				details: {
					query: input.query,
					activated,
					alreadyActive,
					totalDeferred: options.index.length,
				} satisfies ToolSearchDetails,
			};
		},
	};
}
