import { describe, expect, it } from "vitest";
import { listPluginManifestResources, parsePluginManifest } from "../src/manifest.js";

const baseManifest = {
	id: "agent-legacy-test",
	name: "Agent legacy test",
	version: "1.0.0",
	pluginApiVersion: "^2.0.0",
	entry: "dist/index.js",
	moduleFederation: { remoteName: "agent_legacy_test", expose: "./plugin" },
};

/** 团队移除前（ADR-0184）发布的插件清单：写了 `agent.teams` 与智能体的 `roles`。 */
const legacyTeamManifest = {
	...baseManifest,
	agent: {
		agents: [
			{ id: "lead", name: "Lead", systemPrompt: "You lead.", roles: ["master", "master"] },
			{ id: "dev", name: "Dev", systemPrompt: "You build.", roles: ["developer"] },
		],
		teams: [
			{
				id: "squad",
				name: "Squad",
				workflowPath: "agent/workflows/squad.md",
				members: [
					{ agent: "lead", responsibility: "Owns the result." },
					{ role: "developer", responsibility: "Builds it.", instructionsPath: "agent/briefs/dev.md" },
				],
			},
		],
	},
};

describe("plugin manifests written for Agent Team", () => {
	it("still install: agent.teams is accepted and dropped", () => {
		const manifest = parsePluginManifest(legacyTeamManifest);

		expect(manifest.agent?.agents?.map((agent) => agent.id)).toEqual(["lead", "dev"]);
		expect(manifest.agent).not.toHaveProperty("teams");
	});

	it("do not ask the packager to ship team workflow or member brief files", () => {
		const manifest = parsePluginManifest(legacyTeamManifest);

		expect(listPluginManifestResources(manifest).map((resource) => resource.path)).not.toEqual(
			expect.arrayContaining(["agent/workflows/squad.md", "agent/briefs/dev.md"]),
		);
	});

	it("keep the roles they declared on agents, deduplicated", () => {
		const manifest = parsePluginManifest(legacyTeamManifest);

		expect(manifest.agent?.agents?.[0]?.roles).toEqual(["master"]);
	});

	it("still reject a malformed role, since the agents schema stays closed", () => {
		expect(() =>
			parsePluginManifest({
				...baseManifest,
				agent: { agents: [{ id: "dev", name: "Dev", systemPrompt: "You build.", roles: ["Not A Slug"] }] },
			}),
		).toThrow();
	});
});
