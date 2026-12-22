import { describe, expect, it } from "vitest";
import {
	filterVisibleSettingsTabs,
	getSettingsSectionsByTab,
	groupVisibleSettingsTabs,
	SETTINGS_TAB_GROUPS,
	SETTINGS_TABS,
	type SettingsTabVisibilityContext,
} from "./registry";

const BASE: SettingsTabVisibilityContext = {
	isMac: false,
	isWindows: false,
};

function visibleKeys(context: Partial<SettingsTabVisibilityContext>): string[] {
	return filterVisibleSettingsTabs(SETTINGS_TABS, { ...BASE, ...context }).map((tab) => tab.key);
}

describe("设置标签可见性", () => {
	it("远程连接在所有平台上出现", () => {
		expect(visibleKeys({ isWindows: true })).toContain("remote");
		expect(visibleKeys({ isMac: true })).toContain("remote");
		expect(visibleKeys({})).toContain("remote");
	});

	it("macOnly 标签仅在 Mac 上出现", () => {
		expect(visibleKeys({ isMac: true })).toEqual(expect.arrayContaining(["appshot", "permissions"]));
		expect(visibleKeys({ isWindows: true })).not.toContain("appshot");
		expect(visibleKeys({ isWindows: true })).not.toContain("permissions");
	});

	it("无平台限制的标签在任何平台都可见", () => {
		for (const context of [{ isMac: true }, { isWindows: true }, {}]) {
			expect(visibleKeys(context)).toEqual(expect.arrayContaining(["general", "appearance", "models"]));
		}
	});
});

describe("更多选项入口", () => {
	it("排在标签列表最后", () => {
		expect(SETTINGS_TABS.at(-1)?.key).toBe("extensions");
	});

	it("不带平台限制，任何环境都能进插件页面", () => {
		expect(visibleKeys({})).toContain("extensions");
		expect(visibleKeys({ isMac: true })).toContain("extensions");
	});
});

describe("设置侧栏分组", () => {
	it("分组顺序固定为应用 → Agent → 连接 → 数据与系统", () => {
		expect(SETTINGS_TAB_GROUPS.map((group) => group.key)).toEqual(["app", "agent", "connection", "data"]);
	});

	it("每个可见标签恰好落进一个分组，不归组的排到最后", () => {
		for (const context of [{ isMac: true }, { isWindows: true }, {}]) {
			const sections = groupVisibleSettingsTabs(SETTINGS_TABS, { ...BASE, ...context });
			const keys = sections.flatMap((section) => section.tabs.map((tab) => tab.key));

			expect(keys.slice().sort()).toEqual(visibleKeys(context).slice().sort());
			expect(sections.at(-1)?.key).toBe("ungrouped");
			expect(sections.at(-1)?.tabs.map((tab) => tab.key)).toEqual(["extensions"]);
		}
	});

	it("平台不可见的标签不留下空分组", () => {
		const sections = groupVisibleSettingsTabs(SETTINGS_TABS, { isMac: false, isWindows: true });
		const appKeys = sections.find((section) => section.key === "app")?.tabs.map((tab) => tab.key);

		// 应用快照是 macOnly，Windows 上应用组里不应只剩它占位。
		expect(appKeys).not.toContain("appshot");
		expect(sections.every((section) => section.tabs.length > 0)).toBe(true);
	});
});

describe("蜂巢模式入口", () => {
	it("在每个平台的 Agent 组里紧跟 Agent 配置，并能被设置搜索定位", () => {
		for (const context of [{ isMac: true }, { isWindows: true }, {}]) {
			const agent = groupVisibleSettingsTabs(SETTINGS_TABS, { ...BASE, ...context }).find(
				(section) => section.key === "agent",
			);
			const keys = agent?.tabs.map((tab) => tab.key) ?? [];
			expect(keys.slice(0, 2)).toEqual(["context", "swarm"]);
		}
		expect(getSettingsSectionsByTab("swarm").map((section) => section.id)).toEqual([
			"swarm-mode",
			"swarm-workers",
			"swarm-safety",
		]);
	});
});

describe("实验性功能入口", () => {
	it("没有实验性功能时隐藏，有实验性功能时排在 Agent 组最后", () => {
		const agent = SETTINGS_TABS.filter((tab) => tab.group === "agent");
		expect(agent.at(-1)?.key).toBe("experimental");
		expect(visibleKeys({})).not.toContain("experimental");
		expect(visibleKeys({ isMac: true })).not.toContain("experimental");
		expect(visibleKeys({ isWindows: true })).not.toContain("experimental");
		expect(visibleKeys({ hasExperimentalFeatures: true })).toContain("experimental");
		expect(visibleKeys({ isMac: true, hasExperimentalFeatures: true })).toContain("experimental");
		expect(visibleKeys({ isWindows: true, hasExperimentalFeatures: true })).toContain("experimental");
	});
});

describe("侧栏图标底色", () => {
	it("每个标签都带图标底色 token 类", () => {
		for (const tab of SETTINGS_TABS) {
			expect(tab.iconBackgroundClass).toMatch(/^bg-settings-icon-\d$/);
		}
	});
});
