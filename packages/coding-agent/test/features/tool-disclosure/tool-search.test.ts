import type { RuntimeToolDefinition } from "@vetta/runtime-core/kernel";
import { describe, expect, it } from "vitest";
import { CodingAgentToolDisclosureRuntime } from "../../../src/features/tool-disclosure/index.js";

const SCOPE = { mode: "scope", scope: "cli" } as const;

describe("tool_search over deferred tools", () => {
	it("ranks name matches above description matches and breaks ties by name", async () => {
		const eligible = toolMap([
			tool("mcp_docs_lookup", "Search pages"),
			tool("mcp_pages_read", "Read docs"),
			tool("mcp_alpha_docs", "Unrelated"),
			...filler(14),
		]);
		const disclosure = mcpDisclosure(eligible);

		const result = await search(disclosure, eligible, { query: "docs pages" });

		expect(result.details).toMatchObject({
			activated: [{ name: "mcp_docs_lookup" }, { name: "mcp_pages_read" }, { name: "mcp_alpha_docs" }],
		});
		expect((await search(disclosure, eligible, { query: "  " })).content).toEqual([
			{
				type: "text",
				text:
					'No MCP tools matched "  " (17 deferred tool(s) indexed). ' +
					"Try different keywords taken from the MCP tool list in the system prompt.",
			},
		]);
	});

	it("keeps the schema, clamps max_results and reports loaded and already loaded tools", async () => {
		const eligible = toolMap(Array.from({ length: 16 }, (_, index) => tool(`mcp_docs_t${index}`, "Docs page")));
		const disclosure = mcpDisclosure(eligible);
		const toolSearch = disclosure.partition({ activation: SCOPE, eligible }).listed.get("tool_search");

		expect(toolSearch).toMatchObject({
			name: "tool_search",
			label: "Tool Search",
			inputSchema: { type: "object", required: ["query"] },
		});
		expect(toolSearch?.description).toContain("next model step in the same turn");
		expect(toolSearch?.description).toContain("at most one broader retry");

		await search(disclosure, eligible, { query: "mcp_docs_t1", max_results: 1 });
		const result = await search(disclosure, eligible, { query: "docs", max_results: 99 });

		expect(result.details).toMatchObject({ query: "docs", totalDeferred: 16 });
		const details = result.details as { activated: { name: string }[]; alreadyActive: string[] };
		expect(details.activated).toHaveLength(9);
		expect(details.alreadyActive).toEqual(["mcp_docs_t1"]);
		expect(result.content[0]).toMatchObject({
			type: "text",
			text: expect.stringMatching(/^Activated 9 MCP tool\(s\) — callable from now on:\n- mcp_docs_t0: Docs page\n/),
		});
		expect((result.content[0] as { text: string }).text.endsWith("\nAlready active: mcp_docs_t1")).toBe(true);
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

/** Every tool in the map is an MCP tool the Session can see. */
function mcpDisclosure(mcpTools: ReadonlyMap<string, RuntimeToolDefinition>): CodingAgentToolDisclosureRuntime {
	return new CodingAgentToolDisclosureRuntime({
		readMcpCatalog: () => [...mcpTools.values()].map(({ name, description }) => ({ name, description })),
	});
}

function filler(count: number): RuntimeToolDefinition[] {
	return Array.from({ length: count }, (_, index) => tool(`mcp_other_${index}`, "Other"));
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
