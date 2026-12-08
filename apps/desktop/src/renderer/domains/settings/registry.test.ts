import { describe, expect, it } from "vitest";
import {
	filterVisibleSettingsTabs,
	findSettingsSection,
	isSettingsSectionVisible,
	SETTINGS_GROUPS,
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
	it("远程连接与安全与权限在所有平台上出现", () => {
		for (const context of [{ isWindows: true }, { isMac: true }, {}]) {
			expect(visibleKeys(context)).toEqual(expect.arrayContaining(["remote", "permissions", "environment"]));
		}
	});

	it("macOnly 标签仅在 Mac 上出现", () => {
		expect(visibleKeys({ isMac: true })).toContain("appshot");
		expect(visibleKeys({ isWindows: true })).not.toContain("appshot");
	});

	it("无平台限制的标签在任何平台都可见", () => {
		for (const context of [{ isMac: true }, { isWindows: true }, {}]) {
			expect(visibleKeys(context)).toEqual(expect.arrayContaining(["general", "appearance", "models"]));
		}
	});
});

describe("设置分级与内部迁移", () => {
	it("所有标签都归属在已注册的分组内", () => {
		const groupIds = new Set(SETTINGS_GROUPS.map((group) => group.id));
		for (const tab of SETTINGS_TABS) {
			expect(groupIds.has(tab.group)).toBe(true);
		}
	});

	it("网络代理已归属到环境与网络，执行安全归属到安全与权限", () => {
		expect(findSettingsSection("general-network")?.tab).toBe("environment");
		expect(findSettingsSection("permissions-execution")?.tab).toBe("permissions");
	});

	it("系统权限分区仅在 macOS 可见，执行安全在所有平台可见，隐藏分区被过滤", () => {
		const systemSection = findSettingsSection("permissions-system");
		const executionSection = findSettingsSection("permissions-execution");
		const petDecoration = findSettingsSection("pet-decoration");

		expect(systemSection).toBeDefined();
		expect(executionSection).toBeDefined();
		expect(petDecoration).toBeDefined();

		expect(isSettingsSectionVisible(systemSection!, { isMac: true, isWindows: false })).toBe(true);
		expect(isSettingsSectionVisible(systemSection!, { isMac: false, isWindows: true })).toBe(false);
		expect(isSettingsSectionVisible(executionSection!, { isMac: false, isWindows: true })).toBe(true);
		expect(isSettingsSectionVisible(petDecoration!, { isMac: true, isWindows: false })).toBe(false);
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
