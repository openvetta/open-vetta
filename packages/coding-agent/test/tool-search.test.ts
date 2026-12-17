import { describe, expect, test } from "vitest";
import { buildSystemPrompt } from "../src/model-context/index.js";

describe("system prompt tool sections", () => {
	const mcpTools = [{ name: "mcp_notion_create_page", description: "Create a page in Notion" }];

	test("an empty deferred index renders no Deferred tools block", () => {
		const prompt = buildSystemPrompt({ selectedTools: ["read"], contextFiles: [], skills: [], toolIndex: [] });
		expect(prompt).not.toContain("# Deferred tools");
	});

	test("MCP tools sent in full keep direct usage guidance", () => {
		const prompt = buildSystemPrompt({
			selectedTools: ["read"],
			contextFiles: [],
			skills: [],
			mcpTools,
		});
		expect(prompt).toContain("**MCP tool usage**");
		expect(prompt).not.toContain("tool_search");
	});
});
