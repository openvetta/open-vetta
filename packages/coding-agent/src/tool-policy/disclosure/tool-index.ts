import type { RuntimeToolDefinition } from "@vetta/runtime-core/kernel";
import { isAlwaysLoaded } from "./always-loaded-tools.js";
import type { ToolIndexEntry, ToolOrigin } from "./contracts.js";

const SUMMARY_MAX_LENGTH = 120;
const MAX_LISTED_PARAMS = 4;
/** An MCP server with more eligible tools than this renders as one line of names. */
const MCP_SERVER_SUMMARY_LIMIT = 12;

const INDEX_HEADER = `# Deferred tools

These tools are available but not loaded; only their names and one-line summaries are listed here. Before calling one, load it with \`tool_search\` — \`select:<name>[,<name>…]\` for exact names, or keywords. Loaded tools stay callable for the rest of the session. Load everything a task needs in one call. When the user asks for a specific MCP server or tool, load and use it instead of a built-in equivalent.`;

/** Eligible tools that are not always loaded, grouped by origin and sorted by code unit. Ignores the ledger. */
export function buildToolIndex(
	eligible: ReadonlyMap<string, RuntimeToolDefinition>,
	originOf: (name: string) => ToolOrigin,
): readonly ToolIndexEntry[] {
	const entries: ToolIndexEntry[] = [];
	for (const [name, tool] of eligible) {
		const origin = originOf(name);
		if (isAlwaysLoaded(name, origin)) continue;
		entries.push({
			name,
			origin,
			summary: summarizeDescription(tool.description),
			requiredParams: readRequiredParams(tool.inputSchema),
			description: tool.description,
		});
	}
	return entries.sort(compareIndexOrder);
}

/** Index order: origin group (built-in, extension, plugins, MCP servers), then name, by code unit. */
export function compareIndexOrder(
	left: { readonly name: string; readonly origin: ToolOrigin },
	right: { readonly name: string; readonly origin: ToolOrigin },
): number {
	return (
		compareCodeUnits(originGroupKey(left.origin), originGroupKey(right.origin)) ||
		compareCodeUnits(left.name, right.name)
	);
}

/** The `# Deferred tools` system prompt block; empty when nothing is deferred. */
export function renderToolIndex(entries: readonly ToolIndexEntry[]): string {
	if (entries.length === 0) return "";
	const groups = new Map<string, ToolIndexEntry[]>();
	for (const entry of entries) {
		const heading = originHeading(entry.origin);
		const group = groups.get(heading) ?? [];
		group.push(entry);
		groups.set(heading, group);
	}
	const sections = [...groups].map(([heading, group]) => {
		if (group[0]?.origin.kind === "mcp" && group.length > MCP_SERVER_SUMMARY_LIMIT) {
			return `## ${heading} (${group.length} tools)\n${group.map(({ name }) => name).join(", ")}`;
		}
		return `## ${heading}\n${group.map(renderEntry).join("\n")}`;
	});
	return `${INDEX_HEADER}\n\n${sections.join("\n")}`;
}

/** Words that name where a tool comes from; search matches them too. */
export function originLabel(origin: ToolOrigin): string {
	switch (origin.kind) {
		case "plugin":
			return `plugin ${origin.pluginId}`;
		case "mcp":
			return `mcp ${origin.server}`;
		case "extension":
			return "extension";
		case "session":
			return "session";
		case "builtin":
			return "built-in";
	}
}

export function compareCodeUnits(left: string, right: string): number {
	return left < right ? -1 : left > right ? 1 : 0;
}

function renderEntry(entry: ToolIndexEntry): string {
	const params =
		entry.requiredParams.length === 0
			? ""
			: `(${entry.requiredParams.slice(0, MAX_LISTED_PARAMS).join(", ")}${entry.requiredParams.length > MAX_LISTED_PARAMS ? ", …" : ""})`;
	return entry.summary ? `- ${entry.name}${params}: ${entry.summary}` : `- ${entry.name}${params}`;
}

function originHeading(origin: ToolOrigin): string {
	switch (origin.kind) {
		case "plugin":
			return `Plugin ${origin.pluginId}`;
		case "mcp":
			return `MCP ${origin.server}`;
		case "extension":
			return "Extension";
		case "session":
			return "Session";
		case "builtin":
			return "Built-in";
	}
}

/** Fixed group order: built-in, extension, plugins by id, MCP servers by name. */
function originGroupKey(origin: ToolOrigin): string {
	switch (origin.kind) {
		case "builtin":
			return "0";
		case "session":
			return "1";
		case "extension":
			return "2";
		case "plugin":
			return `3:${origin.pluginId}`;
		case "mcp":
			return `4:${origin.server}`;
	}
}

/** First sentence of the first paragraph, whitespace collapsed, cut at a word boundary. */
function summarizeDescription(description: string): string {
	const paragraph =
		description
			.split(/\n\s*\n/)
			.map((block) => block.replace(/\s+/g, " ").trim())
			.find((block) => block.length > 0) ?? "";
	const sentence = /^.*?[.!?。！？](?=\s|$)/.exec(paragraph)?.[0] ?? paragraph;
	if (sentence.length <= SUMMARY_MAX_LENGTH) return sentence;
	const cut = sentence.slice(0, SUMMARY_MAX_LENGTH);
	const wordEnd = cut.lastIndexOf(" ");
	return `${(wordEnd > SUMMARY_MAX_LENGTH / 2 ? cut.slice(0, wordEnd) : cut).trimEnd()}…`;
}

function readRequiredParams(inputSchema: Readonly<Record<string, unknown>>): readonly string[] {
	const required = inputSchema.required;
	const properties = inputSchema.properties;
	if (!Array.isArray(required) || typeof properties !== "object" || properties === null) return [];
	const requiredNames = new Set(required.filter((name): name is string => typeof name === "string"));
	return Object.keys(properties).filter((name) => requiredNames.has(name));
}
