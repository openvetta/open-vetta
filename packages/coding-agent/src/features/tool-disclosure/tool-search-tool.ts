import { type Static, Type } from "@sinclair/typebox";
import type { RuntimeToolDefinition } from "@vetta/runtime-core/kernel";
import type { ToolIndexEntry, ToolOrigin } from "../../tool-policy/disclosure/contracts.js";
import { TOOL_SEARCH_TOOL_NAME } from "../../tool-policy/disclosure/tool-search-name.js";
import { parseToolSearchQuery, scoreToolIndex } from "../../tool-policy/disclosure/tool-search-scoring.js";
import { CODING_AGENT_MODEL_TOOL_ORDER } from "../../tool-policy/model-tool-order.js";

const toolSearchSchema = Type.Object({
	description: Type.Optional(
		Type.String({
			description: "Brief user-facing reason for this tool call (max 100 chars).",
			maxLength: 100,
		}),
	),
	query: Type.String({
		description:
			'Either "select:name_a,name_b" for exact names from the "Deferred tools" list, or space-separated keywords matched against tool names, descriptions, and plugin or MCP server names.',
	}),
	max_results: Type.Optional(
		Type.Number({ description: "Maximum number of tools a keyword query loads (default 5, max 10)." }),
	),
});

export type ToolSearchInput = Static<typeof toolSearchSchema>;

export interface ToolSearchDetails {
	readonly query: string;
	readonly activated: readonly { readonly name: string; readonly summary: string; readonly origin: ToolOrigin }[];
	readonly alreadyActive: readonly string[];
	readonly totalDeferred: number;
}

export const TOOL_SEARCH_DESCRIPTION = `Load deferred tools so they become callable.

Only some tools are loaded up front. Every other available tool is listed in the "Deferred tools" section of the system prompt and cannot be called until it is loaded. Loaded tools stay callable for the rest of the session, starting with your next step in this turn.

Query forms:
- "select:name_a,name_b" loads exactly those tools. Prefer this when you know the names from the list.
- Keywords (a capability like "chart" or "image edit", a plugin or MCP server name, or part of a tool name) load the best matches.

Guidance:
- Load every tool the task needs in one call.
- If nothing matches, retry once with broader words taken from the list, then stop. Do not guess tool names.`;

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
		modelOrder: CODING_AGENT_MODEL_TOOL_ORDER.toolSearch,
		async execute(request) {
			const input = request.input;
			const query = parseToolSearchQuery(input.query);
			const entriesByName = new Map(options.index.map((entry) => [entry.name, entry]));
			const unknown = query.kind === "select" ? query.names.filter((name) => !entriesByName.has(name)) : [];
			const matches =
				query.kind === "select"
					? query.names.flatMap((name) => entriesByName.get(name) ?? [])
					: scoreToolIndex(query.terms, options.index).slice(0, clampMaxResults(input.max_results));
			const added = new Set(
				options.activate(
					matches.map(({ name }) => name),
					input.query,
				),
			);
			const activated = matches
				.filter(({ name }) => added.has(name))
				.map(({ name, summary, origin }) => ({ name, summary, origin }));
			const alreadyActive = matches.filter(({ name }) => !added.has(name)).map(({ name }) => name);
			const lines: string[] = [];
			if (activated.length > 0) {
				lines.push(`Loaded ${activated.length} tool(s), callable from your next step:`);
				for (const tool of activated) lines.push(`- ${tool.name}: ${tool.summary}`);
			}
			if (alreadyActive.length > 0) lines.push(`Already loaded: ${alreadyActive.join(", ")}`);
			if (unknown.length > 0) lines.push(`Not in the deferred list: ${unknown.join(", ")}`);
			if (matches.length === 0 && unknown.length === 0) {
				lines.push(
					`No deferred tool matched "${input.query}" (${options.index.length} listed). ` +
						'Use names from the "Deferred tools" list, e.g. select:<name>.',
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

function clampMaxResults(value: number | undefined): number {
	return Math.min(Math.max(1, Math.floor(value ?? 5)), 10);
}
