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

/** 智能体档案（ADR-0186）与团队（ADR-0184）移除前发布的插件清单。 */
const legacyManifest = {
	...baseManifest,
	agent: {
		skillPaths: ["agent/skills/review"],
		agents: [
			{
				id: "lead",
				name: "Lead",
				avatar: "agent/agents/lead.webp",
				systemPromptPath: "agent/agents/lead.md",
				roles: ["master"],
			},
			// 一份放到今天会被拒的写法：字段既然整体丢弃，就不该再挡住安装。
			{ id: "Not A Slug", name: "Dev", systemPrompt: "You build.", roles: ["Not A Slug"] },
		],
		teams: [
			{
				id: "squad",
				name: "Squad",
				workflowPath: "agent/workflows/squad.md",
				members: [{ agent: "lead", responsibility: "Owns the result.", instructionsPath: "agent/briefs/dev.md" }],
			},
		],
	},
};

describe("plugin manifests written for agent profiles and Agent Team", () => {
	it("still install, with agent.agents and agent.teams dropped and the skills kept", () => {
		const manifest = parsePluginManifest(legacyManifest);

		expect(manifest.agent).not.toHaveProperty("agents");
		expect(manifest.agent).not.toHaveProperty("teams");
		expect(manifest.agent?.skillPaths).toEqual(["agent/skills/review"]);
	});

	it("do not ask the packager to ship persona, avatar, workflow or brief files", () => {
		const manifest = parsePluginManifest(legacyManifest);

		expect(listPluginManifestResources(manifest).map((resource) => resource.path)).toEqual([
			"dist/index.js",
			"agent/skills/review",
		]);
	});
});
