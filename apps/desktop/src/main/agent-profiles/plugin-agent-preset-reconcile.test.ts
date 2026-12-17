import { describe, expect, it } from "vitest";
import {
	AGENT_PROFILES_SCHEMA_VERSION,
	type AgentBlueprint,
	type AgentProfile,
	parseAgentProfilesDocument,
	pluginBlueprintId,
} from "../../shared/agent-profiles.js";
import { pluginAgentProfileId, reconcilePluginAgentPresets } from "./plugin-agent-preset-reconcile.js";
import type { PluginAgentPreset } from "./plugin-agent-presets.js";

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

const designerPreset: PluginAgentPreset = {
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

/** A profile the user created on the host's old `executor` persona, as existing installations hold it. */
const legacyDeveloper: AgentProfile = {
	id: "d9e51357-04b8-481d-af80-a08e1a362322",
	revision: 2,
	name: "Developer",
	description: "Implements the plan.",
	mentionHandle: "dev",
	blueprintId: "executor",
	abilities: { selectionMode: "all", skills: [], mcpServers: [], plugins: [] },
	createdAt: 1,
	updatedAt: 1,
};

function reconcile(profiles: readonly AgentProfile[], presets: readonly PluginAgentPreset[], declared?: Set<string>) {
	return reconcilePluginAgentPresets({ profiles, presets, declaredBlueprintIds: declared, now: () => 100 });
}

function installed(presets: readonly PluginAgentPreset[] = [designerPreset]): readonly AgentProfile[] {
	const result = reconcile([legacyDeveloper], presets);
	if (!result) throw new Error("expected the presets to be installed");
	return result.profiles;
}

function designer(profiles: readonly AgentProfile[]): AgentProfile | undefined {
	return profiles.find((profile) => profile.blueprintId === BLUEPRINT_ID);
}

/** The library still validates as a stored document: ids and handles stay unique. */
function expectStorable(profiles: readonly AgentProfile[]): void {
	expect(() =>
		parseAgentProfilesDocument({ schemaVersion: AGENT_PROFILES_SCHEMA_VERSION, revision: 1, profiles }),
	).not.toThrow();
}

describe("plugin agent preset reconcile", () => {
	it("installs a plugin agent stamped with its provider, leaving avatar and prompt to the blueprint", () => {
		const result = reconcile([legacyDeveloper], [designerPreset]);

		expect(result?.installedIds).toEqual([pluginAgentProfileId(PLUGIN_ID, "designer")]);
		const profile = designer(result?.profiles ?? []);
		expect(profile).toMatchObject({ id: pluginAgentProfileId(PLUGIN_ID, "designer"), name: "设计师" });
		// 语言包 key 随档案落盘：字面量只有默认语言，界面靠 key 跟随切换。
		expect(profile?.source).toEqual({ kind: "plugin", pluginId: PLUGIN_ID, nameKey: "agent.designer.name" });
		// 头像与人设不落档案：提供方换图、升级提示词之后，存量用户才跟得上。
		expect(profile?.avatar).toBeUndefined();
		expect(profile?.systemPrompt).toBeUndefined();
	});

	it("does nothing on a second run", () => {
		expect(reconcile(installed(), [designerPreset])).toBeUndefined();
	});

	it("overwrites what the user edited on a plugin-owned agent", () => {
		const edited = installed().map((profile) =>
			profile.blueprintId === BLUEPRINT_ID ? { ...profile, name: "我改的名字", systemPrompt: "mine" } : profile,
		);

		const profile = designer(reconcile(edited, [designerPreset])?.profiles ?? []);

		expect(profile?.name).toBe("设计师");
		expect(profile?.systemPrompt).toBeUndefined();
	});

	it("puts a missing preset back, because the provider owns it", () => {
		const withoutDesigner = installed().filter((profile) => profile.blueprintId !== BLUEPRINT_ID);

		expect(designer(reconcile(withoutDesigner, [designerPreset])?.profiles ?? [])).toBeDefined();
	});

	it("drops a plugin agent no installed plugin declares any more", () => {
		const library = installed([designerPreset, developerPreset]);

		const result = reconcile(library, [developerPreset], new Set([DEVELOPER_BLUEPRINT]));

		expect(result?.removedIds).toEqual([pluginAgentProfileId(PLUGIN_ID, "designer")]);
		expect(designer(result?.profiles ?? [])).toBeUndefined();
		// 用户自建的档案没有提供方戳，永远不当残骸清。
		expect(result?.profiles.some((profile) => profile.id === legacyDeveloper.id)).toBe(true);
	});

	it("keeps the profiles of a plugin that is merely disabled", () => {
		// 插件被禁用：它这一轮解析不出任何预设，但清单还在，声明也还在。
		expect(reconcile(installed(), [], new Set([BLUEPRINT_ID]))).toBeUndefined();
	});

	it("claims an existing profile by its legacy blueprint id instead of laying down a duplicate", () => {
		const result = reconcile([legacyDeveloper], [{ ...designerPreset, legacyBlueprintIds: ["executor"] }]);

		expect(result?.profiles).toHaveLength(1);
		// 档案 id 保住了（会话里的绑定挂在它上面），内容换成清单这一份。
		expect(result?.profiles[0]).toMatchObject({
			id: legacyDeveloper.id,
			blueprintId: BLUEPRINT_ID,
			name: "设计师",
			source: { kind: "plugin", pluginId: PLUGIN_ID, nameKey: "agent.designer.name" },
		});
	});

	it("gives a preset agent a free handle when the user already took it", () => {
		const taken = { ...legacyDeveloper, mentionHandle: "designer" };

		const result = reconcile([taken], [designerPreset]);

		expect(designer(result?.profiles ?? [])?.mentionHandle).toBe("designer-2");
		expectStorable(result?.profiles ?? []);
	});

	it("leaves agents the user built on a preset's persona alone", () => {
		// 用户基于「设计师」人设自建的档案：没有提供方戳，blueprint 是现行 id，排在预设档案前面。
		const own: AgentProfile = {
			...legacyDeveloper,
			id: "0a1a65a5-e2e0-456f-a9ce-486b2afa2f07",
			name: "我的设计师",
			mentionHandle: "my-designer",
			blueprintId: BLUEPRINT_ID,
		};

		const result = reconcile([own, ...installed()], [designerPreset]);

		expect(result).toBeUndefined();
	});

	it("does not hand a preset a handle that an unclaimed legacy profile still holds", () => {
		const library = installed().map((profile) =>
			profile.blueprintId === BLUEPRINT_ID ? { ...profile, mentionHandle: "renamed" } : profile,
		);
		// 预设档案被改了号；另有一份历史 blueprint 档案占着清单里的短名。
		const legacy = { ...legacyDeveloper, id: "d9e51357-0000-4000-8000-000000000001", mentionHandle: "designer" };

		const result = reconcile([legacy, ...library], [{ ...designerPreset, legacyBlueprintIds: ["executor"] }]);

		// 规范 id 优先认领，历史档案不被动，也就保住了它手里的号。
		expect(result?.profiles.find((profile) => profile.id === legacy.id)).toEqual(legacy);
		expect(designer(result?.profiles ?? [])?.mentionHandle).toBe("designer-2");
		expectStorable(result?.profiles ?? []);
	});
});
