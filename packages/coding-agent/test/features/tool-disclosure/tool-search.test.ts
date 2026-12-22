import type { RuntimeToolDefinition } from "@vetta/runtime-core/kernel";
import { describe, expect, it } from "vitest";
import { CodingAgentToolDisclosureRuntime } from "../../../src/features/tool-disclosure/index.js";

const SCOPE = { mode: "scope", scope: "cli" } as const;

describe("tool_search over deferred tools", () => {
	it("lists keyword matches ranked name over origin over description without loading them", async () => {
		const eligible = toolMap([
			tool("mcp_docs_lookup", "Search pages"),
			tool("mcp_wiki_read", "Read docs"),
			tool("mcp_wiki_Docs", "Unrelated"),
			tool("render_chart", "Draw a chart"),
		]);
		const disclosure = disclosureFor(eligible, { render_chart: "docs-plugin" });

		const result = await search(disclosure, eligible, { query: "docs", max_results: 10 });

		expect(details(result).candidates.map(({ name }) => name)).toEqual([
			"mcp_docs_lookup",
			"mcp_wiki_Docs",
			"render_chart",
			"mcp_wiki_read",
		]);
		expect(details(result).activated).toEqual([]);
		expect(disclosure.readLedger().sequence).toEqual([]);
		expect(text(result).split("\n")[0]).toBe(
			"Matching tools, not loaded yet. Load only the ones this task needs with select:name_a,name_b:",
		);
		expect(details(result).candidates[2]).toEqual({
			name: "render_chart",
			summary: "Draw a chart",
			origin: { kind: "plugin", pluginId: "docs-plugin" },
		});
		expect(text(await search(disclosure, eligible, { query: "  " }))).toBe(
			'No deferred tool matched "  " (4 listed). Use names from the "Deferred tools" list, e.g. select:<name>.',
		);
	});

	it("loads exact names with select:, reports unknown and already loaded names, and ignores max_results", async () => {
		const eligible = toolMap(Array.from({ length: 4 }, (_, index) => tool(`mcp_docs_t${index}`, "Docs page. More.")));
		const disclosure = disclosureFor(eligible);

		await search(disclosure, eligible, { query: "select:mcp_docs_t1" });
		const result = await search(disclosure, eligible, {
			query: "select: mcp_docs_t3, mcp_docs_t1,read,mcp_docs_t0",
			max_results: 1,
		});

		expect(text(result)).toBe(
			[
				"Loaded 2 tool(s); their definitions follow. Call each one through call_tool by its exact name:",
				"- mcp_docs_t3: Docs page.",
				"- mcp_docs_t0: Docs page.",
				"Already loaded; their definitions follow again: mcp_docs_t1",
				"Not in the deferred list: read",
			].join("\n"),
		);
		expect(disclosure.readLedger().sequence).toEqual(["mcp_docs_t1", "mcp_docs_t3", "mcp_docs_t0"]);
		expect(details(result)).toMatchObject({ alreadyActive: ["mcp_docs_t1"], totalDeferred: 4 });
	});

	it("loads a selected tool its plugin gate hides, so it is callable once the gate opens", async () => {
		const gated = tool("vetd_install", "Install packages. More.");
		const closed = toolMap([tool("vetd_create", "Create a design")]);
		const disclosure = disclosureFor(closed, { vetd_create: "ui-design", vetd_install: "ui-design" });

		const result = await search(disclosure, closed, { query: "select:vetd_install,vetd_guess" });

		expect(text(result)).toBe(
			[
				"Switched off in the current context, so calling them fails and searching again does not help; do the work another way: vetd_install. If they are switched on later, their definitions follow and you can call them through call_tool.",
				"Not in the deferred list: vetd_guess",
			].join("\n"),
		);
		expect(details(result)).toMatchObject({ activated: [], hidden: ["vetd_install"] });
		const open = toolMap([...closed.values(), gated]);
		const partition = disclosure.partition({ activation: SCOPE, eligible: open });
		expect(partition.late.has("vetd_install")).toBe(true);
		expect(partition.listed.has("vetd_install")).toBe(false);
		expect(partition.unlisted.has("vetd_install")).toBe(false);
	});

	it("reports keyword matches that are already loaded instead of listing them again", async () => {
		const eligible = toolMap([tool("mcp_docs_lookup", "Search pages"), tool("mcp_docs_read", "Read pages")]);
		const disclosure = disclosureFor(eligible);

		await search(disclosure, eligible, { query: "select:mcp_docs_read" });
		const result = await search(disclosure, eligible, { query: "docs" });

		expect(details(result)).toMatchObject({ activated: [], alreadyActive: ["mcp_docs_read"] });
		expect(details(result).candidates.map(({ name }) => name)).toEqual(["mcp_docs_lookup"]);
		expect(disclosure.readLedger().sequence).toEqual(["mcp_docs_read"]);
	});

	it("keeps the schema and clamps keyword results to ten", async () => {
		const eligible = toolMap(Array.from({ length: 16 }, (_, index) => tool(`mcp_docs_t${index}`, "Docs page")));
		const disclosure = disclosureFor(eligible);
		const toolSearch = disclosure.partition({ activation: SCOPE, eligible }).listed.get("tool_search");

		expect(toolSearch).toMatchObject({
			name: "tool_search",
			label: "Tool Search",
			modelOrder: 2200,
			inputSchema: { type: "object", required: ["query"] },
		});
		expect(toolSearch?.description).toContain("call a loaded tool through call_tool by its exact name");
		expect(toolSearch?.description).not.toContain("next step");

		const result = await search(disclosure, eligible, { query: "docs", max_results: 99 });

		expect(details(result).candidates).toHaveLength(10);
	});
});

async function search(
	disclosure: CodingAgentToolDisclosureRuntime,
	eligible: ReadonlyMap<string, RuntimeToolDefinition>,
	input: Record<string, unknown>,
) {
	const toolSearch = disclosure.partition({ activation: SCOPE, eligible }).listed.get("tool_search");
	if (!toolSearch) throw new Error("Expected tool_search to be listed");
	return await toolSearch.execute({
		sessionId: "session",
		turnId: "turn",
		toolCallId: "search",
		input,
		signal: new AbortController().signal,
	});
}

function text(result: { readonly content: readonly unknown[] }): string {
	return (result.content[0] as { text: string }).text;
}

function details(result: { readonly details?: unknown }) {
	return result.details as {
		activated: { name: string; summary: string; origin: unknown }[];
		candidates: { name: string; summary: string; origin: unknown }[];
		alreadyActive: string[];
		totalDeferred: number;
	};
}

/** `mcp_<server>_` tools are MCP tools; names in `plugins` belong to the given plugin. */
function disclosureFor(
	eligible: ReadonlyMap<string, RuntimeToolDefinition>,
	plugins: Readonly<Record<string, string>> = {},
): CodingAgentToolDisclosureRuntime {
	return new CodingAgentToolDisclosureRuntime({
		readMcpCatalog: () =>
			[...eligible.values()]
				.filter(({ name }) => name.startsWith("mcp_"))
				.map(({ name, description }) => ({ name, description })),
		readPluginTools: () => Object.entries(plugins).map(([name, pluginId]) => ({ name, pluginId })),
	});
}

function toolMap(tools: readonly RuntimeToolDefinition[]): ReadonlyMap<string, RuntimeToolDefinition> {
	return new Map(tools.map((entry) => [entry.name, entry]));
}

function tool(name: string, description: string): RuntimeToolDefinition {
	return {
		name,
		label: name,
		description,
		inputSchema: { type: "object" },
		async execute() {
			return { content: [] };
		},
	};
}
