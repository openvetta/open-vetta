import { describe, expect, it } from "vitest";
import { renderMcpToolsInstruction } from "../src/index.js";

describe("MCP prompt section", () => {
	it("renders the existing plain MCP index and truncates descriptions to one line", () => {
		const instruction = renderMcpToolsInstruction(
			[
				{
					name: "mcp_docs_lookup",
					description: `${"x".repeat(205)}\nsecond line`,
				},
			],
			true,
		);

		expect(instruction).toContain("MCP (Model Context Protocol) tools:");
		expect(instruction).toContain(`- mcp_docs_lookup: ${"x".repeat(200)}…`);
		expect(instruction).not.toContain("second line");
		expect(instruction).toContain("**MCP tool usage (deferred)**");
		expect(renderMcpToolsInstruction([], true)).toBe("");
	});

	it("summarizes large deferred indexes by server while keeping the full search index out of the prompt", () => {
		const tools = Array.from({ length: 16 }, (_, index) => ({
			name: `mcp_docs_tool_${index}`,
			description: `Description ${index}`,
		}));

		const instruction = renderMcpToolsInstruction(tools, true);

		expect(instruction).toContain("- docs (16 tools): tool_0, tool_1, tool_2, ...");
		expect(instruction).not.toContain("Description 15");
		expect(instruction).not.toContain("mcp_docs_tool_15");
		expect(instruction).toContain("tool_search");
	});
});
