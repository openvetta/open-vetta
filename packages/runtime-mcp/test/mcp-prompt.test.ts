import { describe, expect, it } from "vitest";
import { renderMcpToolsPromptSection } from "../src/index.js";

describe("MCP prompt section", () => {
	it("lists every tool with a one-line description and the MCP usage rule", () => {
		const instruction = renderMcpToolsPromptSection([
			{
				name: "mcp_docs_lookup",
				description: `${"x".repeat(205)}\nsecond line`,
			},
		]);

		expect(instruction).toContain("MCP (Model Context Protocol) tools:");
		expect(instruction).toContain(`- mcp_docs_lookup: ${"x".repeat(200)}…`);
		expect(instruction).not.toContain("second line");
		expect(instruction).toContain("**MCP tool usage**");
		expect(instruction).not.toContain("tool_search");
		expect(renderMcpToolsPromptSection([])).toBe("");
	});
});
