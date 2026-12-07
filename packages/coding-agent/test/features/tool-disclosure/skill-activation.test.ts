import type { RuntimeToolDefinition } from "@vetta/runtime-core/kernel";
import { describe, expect, it } from "vitest";
import { CodingAgentToolDisclosureRuntime } from "../../../src/features/tool-disclosure/index.js";

const SCOPE = { mode: "scope", scope: "cli" } as const;

describe("skill tool activation", () => {
	it("loads the owning plugin's tools and the tools the body names, in index order", () => {
		const disclosure = new CodingAgentToolDisclosureRuntime({
			readMcpCatalog: () => [{ name: "mcp_docs_lookup", description: "", serverName: "docs" }],
			readPluginTools: () => [
				{ name: "fx_status", pluginId: "fixture-design" },
				{ name: "fx_create", pluginId: "fixture-design" },
				{ name: "render-chart", pluginId: "chart-kit" },
				{ name: "image_generate", pluginId: "image-kit" },
				{ name: "memory", pluginId: "image-kit" },
			],
		});
		disclosure.partition({ activation: SCOPE, eligible: toolMap(["read", "create_goal", "get_goal"]) });

		const loaded = disclosure.activateForSkill(
			{ name: "design", provenance: { kind: "provided", providerType: "plugin", providerId: "fixture-design" } },
			"Draw with render-chart, then call mcp_docs_lookup. Save to memory. Never use image_generated or read. create_goal",
		);

		expect(loaded).toEqual(["create_goal", "render-chart", "fx_create", "fx_status", "mcp_docs_lookup"]);
		expect(disclosure.readLedger().sequence).toEqual(loaded);
	});

	it("loads only mentioned tools for a skill no plugin owns", () => {
		const disclosure = new CodingAgentToolDisclosureRuntime({
			readMcpCatalog: () => [],
			readPluginTools: () => [
				{ name: "fx_create", pluginId: "fixture-design" },
				{ name: "fx_status", pluginId: "fixture-design" },
			],
		});

		expect(disclosure.activateForSkill({ name: "notes" }, "Start with `fx_status`.")).toEqual(["fx_status"]);
		expect(disclosure.activateForSkill({ name: "plain" }, "Nothing to load here.")).toEqual([]);
	});
});

function toolMap(names: readonly string[]): ReadonlyMap<string, RuntimeToolDefinition> {
	return new Map(
		names.map((name) => [
			name,
			{
				name,
				label: name,
				description: name,
				inputSchema: { type: "object" },
				execute: async () => ({ content: [] }),
			},
		]),
	);
}
