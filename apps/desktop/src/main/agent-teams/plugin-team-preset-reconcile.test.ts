import type { AgentBlueprint, AgentTeamDocument, TeamDefinition } from "@vetta/agent-team";
import { createAgentTeamFixture, parseAgentTeamDocument, pluginBlueprintId } from "@vetta/agent-team";
import { describe, expect, it } from "vitest";
import { pluginAgentProfileId } from "../agent-profiles/plugin-agent-preset-reconcile.js";
import type { PluginAgentPreset } from "../agent-profiles/plugin-agent-presets.js";
import {
	type PluginPresetDeclarations,
	pluginTeamId,
	reconcilePluginTeamPresets,
} from "./plugin-team-preset-reconcile.js";
import type { PluginTeamPreset } from "./plugin-team-presets.js";

const PLUGIN_ID = "vetta-ui-design";
const BLUEPRINT_ID = pluginBlueprintId(PLUGIN_ID, "designer");
const PROVIDER_ID = "preset-agent";
const DEVELOPER_BLUEPRINT = pluginBlueprintId(PROVIDER_ID, "developer");

const blueprint: AgentBlueprint = {
	id: BLUEPRINT_ID,
	nameKey: "",
	descriptionKey: "",
	name: "%agent.designer.name%",
	systemPrompt: "You are the design specialist.",
	defaultAbilities: { selectionMode: "all", skills: [], mcpServers: [], plugins: [] },
	source: { kind: "plugin", pluginId: PLUGIN_ID },
	avatarUrl: "data:image/webp;base64,ZmFrZQ==",
	pinnedPlugins: [PLUGIN_ID],
};

const agentPreset: PluginAgentPreset = {
	pluginId: PLUGIN_ID,
	agentId: "designer",
	blueprint,
	profileName: "设计师",
	profileDescription: "画布设计",
	profileTextKeys: { nameKey: "agent.designer.name" },
	mentionHandle: "designer",
	legacyBlueprintIds: [],
	roles: ["designer"],
};

const developerPreset: PluginAgentPreset = {
	pluginId: PROVIDER_ID,
	agentId: "developer",
	blueprint: { ...blueprint, id: DEVELOPER_BLUEPRINT, source: { kind: "plugin", pluginId: PROVIDER_ID } },
	profileName: "开发者",
	profileDescription: "写代码的",
	profileTextKeys: {},
	mentionHandle: "developer",
	legacyBlueprintIds: [],
	roles: ["developer"],
};

const teamPreset: PluginTeamPreset = {
	pluginId: PLUGIN_ID,
	teamId: "design-team",
	name: "设计团队",
	description: "把构想变成可评审的界面",
	textKeys: { nameKey: "team.design.name", descriptionKey: "team.design.description" },
	members: [
		{
			slotKey: "designer",
			blueprintId: BLUEPRINT_ID,
			providerPluginId: PLUGIN_ID,
			responsibility: "Builds the frames.",
		},
	],
	workflow: "Run this team as a design loop.",
	legacyTeamIds: [],
};

/** 同一支团队的下一版：改了名、换了任务书、加了一名由别的插件供货的成员。 */
const nextTeamPreset: PluginTeamPreset = {
	...teamPreset,
	name: "设计与实现团队",
	workflow: "Run this team as a design-then-build loop.",
	members: [
		{ ...teamPreset.members[0]!, responsibility: "Owns the visual result." },
		{
			slotKey: "developer",
			blueprintId: DEVELOPER_BLUEPRINT,
			providerPluginId: PROVIDER_ID,
			role: "developer",
			responsibility: "Implements the frames.",
			instructions: "Ship behind a flag.",
		},
	],
};

function baseDocument(): AgentTeamDocument {
	return createAgentTeamFixture();
}

/** 已安装插件声明过的一切：这一份等价于「presets 里这些就是全部」。 */
function declarationsOf(
	agents: readonly PluginAgentPreset[],
	teams: readonly PluginTeamPreset[],
): PluginPresetDeclarations {
	return {
		agentBlueprintIds: new Set(agents.flatMap((preset) => [preset.blueprint.id, ...preset.legacyBlueprintIds])),
		teamIds: new Set(
			teams.flatMap((preset) => [pluginTeamId(preset.pluginId, preset.teamId), ...preset.legacyTeamIds]),
		),
	};
}

function designTeam(document: AgentTeamDocument): TeamDefinition | undefined {
	return document.teams.find((team) => team.id === pluginTeamId(PLUGIN_ID, "design-team"));
}

describe("plugin team preset reconcile", () => {
	it("installs a plugin agent and its team, stamped with the provider", () => {
		const result = reconcilePluginTeamPresets({
			document: baseDocument(),
			agents: [agentPreset],
			teams: [teamPreset],
		});

		if (!result) throw new Error("expected a reconcile result");
		const installed = result.document.agents.find((agent) => agent.blueprintId === BLUEPRINT_ID);
		expect(installed?.id).toBe(pluginAgentProfileId(PLUGIN_ID, "designer"));
		expect(installed?.name).toBe("设计师");
		// 语言包 key 随档案落盘：字面量只有默认语言，界面靠 key 跟随切换。
		expect(installed?.source).toEqual({ kind: "plugin", pluginId: PLUGIN_ID, nameKey: "agent.designer.name" });
		// 头像不落档案：它是一条内联 data URL，既超出 avatar 字段的长度约定，也会让提供方换图之后
		// 所有存量用户停在旧图上。
		expect(installed?.avatar).toBeUndefined();
		// 人设同样留空，提供方升级提示词时没手改过的用户才跟得上。
		expect(installed?.systemPrompt).toBeUndefined();

		const team = designTeam(result.document);
		expect(team?.source).toEqual({
			kind: "plugin",
			pluginId: PLUGIN_ID,
			nameKey: "team.design.name",
			descriptionKey: "team.design.description",
		});
		expect(team?.members).toHaveLength(1);
		expect(team?.members[0]?.assignment?.instructions).toBe(teamPreset.workflow);
	});

	it("does nothing on a second run", () => {
		const first = reconcilePluginTeamPresets({
			document: baseDocument(),
			agents: [agentPreset],
			teams: [teamPreset],
		});
		if (!first) throw new Error("expected a reconcile result");

		expect(
			reconcilePluginTeamPresets({ document: first.document, agents: [agentPreset], teams: [teamPreset] }),
		).toBeUndefined();
	});

	it("replaces the plugin's team with the version the manifest now declares", () => {
		const installed = reconcilePluginTeamPresets({
			document: baseDocument(),
			agents: [agentPreset, developerPreset],
			teams: [teamPreset],
		});
		if (!installed) throw new Error("expected a reconcile result");
		const before = designTeam(installed.document)!;

		const updated = reconcilePluginTeamPresets({
			document: installed.document,
			agents: [agentPreset, developerPreset],
			teams: [nextTeamPreset],
		});

		if (!updated) throw new Error("expected the team to be rewritten");
		const team = designTeam(updated.document)!;
		expect(team.name).toBe("设计与实现团队");
		expect(team.members).toHaveLength(2);
		// 队长的任务书跟着团队级 workflow 走，队员各带自己的交待。
		expect(team.members[0]?.assignment?.instructions).toBe(nextTeamPreset.workflow);
		expect(team.members[1]?.assignment?.instructions).toBe("Ship behind a flag.");
		expect(team.members[1]?.assignment?.responsibility).toBe("Implements the frames.");
		// 既有成员的 id 不变：运行时状态与会话记录都按成员 id 索引。
		expect(team.members[0]?.id).toBe(before.members[0]?.id);
		expect(team.leaderMemberId).toBe(team.members[0]?.id);
	});

	it("overwrites what the user edited on a plugin-owned agent and team", () => {
		const installed = reconcilePluginTeamPresets({
			document: baseDocument(),
			agents: [agentPreset],
			teams: [teamPreset],
		});
		if (!installed) throw new Error("expected a reconcile result");
		const edited: AgentTeamDocument = {
			...installed.document,
			agents: installed.document.agents.map((agent) =>
				agent.blueprintId === BLUEPRINT_ID ? { ...agent, name: "我改的名字", systemPrompt: "mine" } : agent,
			),
			teams: installed.document.teams.map((team) =>
				team.id === pluginTeamId(PLUGIN_ID, "design-team") ? { ...team, name: "我改的队名" } : team,
			),
		};

		const result = reconcilePluginTeamPresets({
			document: edited,
			agents: [agentPreset],
			teams: [teamPreset],
		});

		if (!result) throw new Error("expected the manifest to win");
		const agent = result.document.agents.find((candidate) => candidate.blueprintId === BLUEPRINT_ID);
		expect(agent?.name).toBe("设计师");
		expect(agent?.systemPrompt).toBeUndefined();
		expect(designTeam(result.document)?.name).toBe("设计团队");
	});

	it("drops a team the plugin no longer declares", () => {
		const installed = reconcilePluginTeamPresets({
			document: baseDocument(),
			agents: [agentPreset],
			teams: [teamPreset],
		});
		if (!installed) throw new Error("expected a reconcile result");

		// 新版本只保留智能体，团队被作者撤掉了。
		const result = reconcilePluginTeamPresets({
			document: installed.document,
			agents: [agentPreset],
			teams: [],
			declarations: declarationsOf([agentPreset], []),
		});

		if (!result) throw new Error("expected the retired team to be dropped");
		expect(designTeam(result.document)).toBeUndefined();
		expect(result.removedTeamIds).toEqual([pluginTeamId(PLUGIN_ID, "design-team")]);
		// 智能体还被声明着，留在库里。
		expect(result.document.agents.some((agent) => agent.blueprintId === BLUEPRINT_ID)).toBe(true);
	});

	it("drops a retired plugin agent and takes it out of the teams the user built", () => {
		const installed = reconcilePluginTeamPresets({
			document: baseDocument(),
			agents: [agentPreset, developerPreset],
			teams: [],
		});
		if (!installed) throw new Error("expected a reconcile result");
		const designer = installed.document.agents.find((agent) => agent.blueprintId === BLUEPRINT_ID)!;
		const developer = installed.document.agents.find((agent) => agent.blueprintId === DEVELOPER_BLUEPRINT)!;
		// 用户把两位插件智能体拉进了自己的团队。
		const userTeam: TeamDefinition = {
			id: "user-team",
			revision: 1,
			name: "我的队",
			description: "",
			leaderMemberId: "member-developer",
			members: [
				{
					id: "member-developer",
					handle: "dev",
					binding: { kind: "reference", agentProfileId: developer.id },
				},
				{
					id: "member-designer",
					handle: "designer-mine",
					binding: { kind: "reference", agentProfileId: designer.id },
				},
			],
			orchestrationPolicyId: "leader-delegates-v1",
			contextPolicyId: "public-results-v1",
			createdAt: 1,
			updatedAt: 1,
		};

		const result = reconcilePluginTeamPresets({
			document: { ...installed.document, teams: [...installed.document.teams, userTeam] },
			agents: [developerPreset],
			teams: [],
			declarations: declarationsOf([developerPreset], []),
		});

		if (!result) throw new Error("expected the retired agent to be dropped");
		expect(result.document.agents.some((agent) => agent.blueprintId === BLUEPRINT_ID)).toBe(false);
		expect(result.removedAgentIds).toEqual([designer.id]);
		// 用户自建的团队活着，只是少了那名跑不起来的成员。
		const survived = result.document.teams.find((team) => team.id === "user-team");
		expect(survived?.members.map((member) => member.id)).toEqual(["member-developer"]);
	});

	it("keeps the assets of a plugin that is merely disabled", () => {
		const installed = reconcilePluginTeamPresets({
			document: baseDocument(),
			agents: [agentPreset],
			teams: [teamPreset],
		});
		if (!installed) throw new Error("expected a reconcile result");

		// 插件被禁用：它这一轮解析不出任何预设，但清单还在，声明也还在。
		const result = reconcilePluginTeamPresets({
			document: installed.document,
			agents: [],
			teams: [],
			declarations: declarationsOf([agentPreset], [teamPreset]),
		});

		expect(result).toBeUndefined();
	});

	it("skips a team whose member profiles cannot be resolved", () => {
		const result = reconcilePluginTeamPresets({ document: baseDocument(), agents: [], teams: [teamPreset] });
		expect(result).toBeUndefined();
	});

	it("leaves agents the user built on a preset's persona alone", () => {
		const installed = reconcilePluginTeamPresets({ document: baseDocument(), agents: [agentPreset], teams: [] });
		if (!installed) throw new Error("expected a reconcile result");
		// 用户基于「设计师」人设自建的档案：没有提供方戳，blueprint 是现行 id。它排在预设档案前面，
		// 正是用户目录名排序后会出现的形状。
		const own = {
			...installed.document.agents.find((agent) => agent.blueprintId === BLUEPRINT_ID)!,
			id: "0a1a65a5-e2e0-456f-a9ce-486b2afa2f07",
			name: "我的设计师",
			mentionHandle: "my-designer",
			source: undefined,
		};
		const document: AgentTeamDocument = { ...installed.document, agents: [own, ...installed.document.agents] };

		const next = reconcilePluginTeamPresets({ document, agents: [agentPreset], teams: [teamPreset] });
		if (!next) throw new Error("expected the team to be installed");
		// 名字、@handle、无提供方戳都原样留着，没被改写成预设。
		expect(next.document.agents.find((agent) => agent.id === own.id)).toEqual(own);
		// 插件团队里那名成员仍是提供方的档案，不是用户自建的那份。
		expect(designTeam(next.document)?.members[0]?.binding).toEqual({
			kind: "reference",
			agentProfileId: pluginAgentProfileId(PLUGIN_ID, "designer"),
		});
		// 整份配置仍然读得出来：@handle 没有撞号。
		expect(() => parseAgentTeamDocument(next.document)).not.toThrow();
	});
});
