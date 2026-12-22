import { type Static, Type } from "@sinclair/typebox";
import type { RuntimeToolDefinition } from "@vetta/runtime-core/kernel";
import type { ToolIndexEntry, ToolOrigin } from "../../tool-policy/disclosure/contracts.js";
import { TOOL_PROXY_NAME } from "../../tool-policy/disclosure/tool-proxy.js";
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
		Type.Number({ description: "Maximum number of matches a keyword query lists (default 5, max 10)." }),
	),
});

export type ToolSearchInput = Static<typeof toolSearchSchema>;

interface ToolSearchMatch {
	readonly name: string;
	readonly summary: string;
	readonly origin: ToolOrigin;
}

export interface ToolSearchDetails {
	readonly query: string;
	readonly activated: readonly ToolSearchMatch[];
	/** Keyword matches that are not loaded; the model loads the ones it needs with `select:`. */
	readonly candidates: readonly ToolSearchMatch[];
	readonly alreadyActive: readonly string[];
	/** Selected names the Session knows that a gate hides right now; they are loaded and become callable once it opens. */
	readonly hidden: readonly string[];
	readonly totalDeferred: number;
}

export const TOOL_SEARCH_DESCRIPTION = `Load tools from the "Deferred tools" list in the system prompt. The result carries each loaded tool's description and input schema; call a loaded tool through ${TOOL_PROXY_NAME} by its exact name. Tools stay loaded for the rest of the session.

- "select:name_a,name_b" loads those exact names from the list. Keywords only list matching tools without loading them; then load the ones you need with select:. Selecting a tool that is already loaded shows its definition again.
- Load everything a task needs in one select: call. If no keyword matches, retry once with broader words from the list, then stop; never guess tool names.`;

/** The loader for deferred tools; it searches only the index it was built with. */
export function createToolSearchTool(options: {
	readonly index: readonly ToolIndexEntry[];
	readonly activate: (toolNames: readonly string[], query: string) => readonly string[];
	readonly isLoaded: (name: string) => boolean;
	/** Loaded in this context window, so only the history holds its definition. */
	readonly isLate: (name: string) => boolean;
	/** Queues the definitions of already loaded tools for the result of this call. */
	readonly announceAgain: (toolNames: readonly string[]) => void;
	/** Deferred tools the Session knows, including ones a plugin gate keeps out of this index. */
	readonly isKnownTool: (name: string) => boolean;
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
			const notIndexed = query.kind === "select" ? query.names.filter((name) => !entriesByName.has(name)) : [];
			// A gated tool is real, only switched off here; loading it now lists it the moment the gate opens.
			const hidden = notIndexed.filter((name) => options.isKnownTool(name));
			const unknown = notIndexed.filter((name) => !hidden.includes(name));
			if (hidden.length > 0) options.activate(hidden, input.query);
			const matches =
				query.kind === "select"
					? query.names.flatMap((name) => entriesByName.get(name) ?? [])
					: scoreToolIndex(query.terms, options.index).slice(0, clampMaxResults(input.max_results));
			// A load stays for the session and puts its definition into the history. Only exact names
			// justify that; keywords list.
			const added = new Set(
				query.kind === "select"
					? options.activate(
							matches.map(({ name }) => name),
							input.query,
						)
					: [],
			);
			const activated = matches.filter(({ name }) => added.has(name)).map(toMatch);
			const candidates =
				query.kind === "keywords" ? matches.filter(({ name }) => !options.isLoaded(name)).map(toMatch) : [];
			const alreadyActive = matches
				.filter(({ name }) => !added.has(name) && options.isLoaded(name))
				.map(({ name }) => name);
			// The model may have lost a definition to compaction or trimming; selecting the name again restores it.
			const repeated = query.kind === "select" ? alreadyActive.filter((name) => options.isLate(name)) : [];
			if (repeated.length > 0) options.announceAgain(repeated);
			const lines: string[] = [];
			if (activated.length > 0) {
				lines.push(
					`Loaded ${activated.length} tool(s); their definitions follow. Call each one through ${TOOL_PROXY_NAME} by its exact name:`,
				);
				for (const tool of activated) lines.push(`- ${tool.name}: ${tool.summary}`);
			}
			if (candidates.length > 0) {
				lines.push("Matching tools, not loaded yet. Load only the ones this task needs with select:name_a,name_b:");
				for (const tool of candidates) lines.push(`- ${tool.name}: ${tool.summary}`);
			}
			if (repeated.length > 0) {
				lines.push(`Already loaded; their definitions follow again: ${repeated.join(", ")}`);
			}
			const other = alreadyActive.filter((name) => !repeated.includes(name));
			if (other.length > 0) lines.push(`Already loaded: ${other.join(", ")}`);
			if (hidden.length > 0) {
				lines.push(
					`Switched off in the current context, so calling them fails and searching again does not help; do the work another way: ${hidden.join(", ")}. If they are switched on later, their definitions follow and you can call them through ${TOOL_PROXY_NAME}.`,
				);
			}
			if (unknown.length > 0) lines.push(`Not in the deferred list: ${unknown.join(", ")}`);
			if (matches.length === 0 && notIndexed.length === 0) {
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
					candidates,
					alreadyActive,
					hidden,
					totalDeferred: options.index.length,
				} satisfies ToolSearchDetails,
			};
		},
	};
}

function toMatch({ name, summary, origin }: ToolIndexEntry): ToolSearchMatch {
	return { name, summary, origin };
}

function clampMaxResults(value: number | undefined): number {
	return Math.min(Math.max(1, Math.floor(value ?? 5)), 10);
}
