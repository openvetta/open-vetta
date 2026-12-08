import { tokenizeCommandSearchQuery } from "@shared/lib/command-search-match";
import { describe, expect, it } from "vitest";
import {
	buildSettingsSearchEntries,
	buildSettingsSearchGroups,
	type SettingsSearchLabelKey,
} from "./build-settings-search";

const DICT: Partial<Record<SettingsSearchLabelKey, string>> = {
	groupGeneral: "常规",
	groupAi: "AI 与知识",
	groupWorkspace: "工作区与交互",
	groupConnectivity: "连接与集成",
	groupSystem: "系统与环境",
	groupExtensions: "扩展",
	tabGeneral: "通用设置",
	tabEnvironment: "环境与网络",
	tabPermissions: "安全与权限",
	tabExtensions: "更多选项",
	"section_general-network": "网络代理",
	"section_permissions-execution": "执行安全",
	"section_permissions-system": "系统权限",
	"settingsSearchKeywords.general-network": "proxy http socks5 代理",
	"settingsSearchKeywords.permissions-execution": "sandbox 沙盒 完全访问",
};

const translate = (key: SettingsSearchLabelKey): string => DICT[key] ?? key;

const GROUP_LABELS = {
	general: "常规",
	ai: "AI 与知识",
	workspace: "工作区与交互",
	connectivity: "连接与集成",
	system: "系统与环境",
	extensions: "扩展",
} as const;

describe("buildSettingsSearchEntries & buildSettingsSearchGroups", () => {
	it("only indexes visible settings sections and plugin extension views (no mcp or hidden sections)", () => {
		const entries = buildSettingsSearchEntries({
			visibility: { isMac: false, isWindows: true },
			extensions: [{ key: "workspace:git/panel", label: "Git 面板", icon: "icon-[a]", pluginName: "Git" }],
			translate,
		});

		expect(entries.some((entry) => entry.id === "settings:general-network")).toBe(true);
		expect(entries.some((entry) => entry.id === "settings:permissions-execution")).toBe(true);
		// Windows 不含 macOS 专属系统权限与 appshot。
		expect(entries.some((entry) => entry.id === "settings:permissions-system")).toBe(false);
		expect(entries.some((entry) => entry.id === "settings:appshot-gesture")).toBe(false);
		// MCP 与隐藏的桌宠装饰不会出现。
		expect(entries.some((entry) => entry.id.startsWith("settings:mcp-"))).toBe(false);
		expect(entries.some((entry) => entry.id === "settings:pet-decoration")).toBe(false);
		// 插件工作区页面纳入扩展组。
		expect(entries.find((entry) => entry.id === "settings-ext:workspace:git/panel")?.groupKey).toBe("extensions");
	});

	it("finds moved proxy and sandbox sections by English/Chinese keyword aliases and groups them under system", () => {
		const entries = buildSettingsSearchEntries({
			visibility: { isMac: true, isWindows: false },
			translate,
		});

		const proxyResult = buildSettingsSearchGroups({
			entries,
			tokens: tokenizeCommandSearchQuery("proxy"),
			groupLabels: GROUP_LABELS,
			overflowLabel: (count) => `还有 ${count} 项`,
		});
		expect(proxyResult.groups).toHaveLength(1);
		expect(proxyResult.groups[0].key).toBe("system");
		expect(proxyResult.groups[0].items.map((item) => item.id)).toContain("settings:general-network");
		expect(proxyResult.entryById.get("settings:general-network")?.action).toEqual({
			kind: "openSection",
			tab: "environment",
			section: "general-network",
		});

		const sandboxResult = buildSettingsSearchGroups({
			entries,
			tokens: tokenizeCommandSearchQuery("沙盒"),
			groupLabels: GROUP_LABELS,
			overflowLabel: (count) => `还有 ${count} 项`,
		});
		expect(sandboxResult.entryById.get("settings:permissions-execution")?.action).toEqual({
			kind: "openSection",
			tab: "permissions",
			section: "permissions-execution",
		});
	});
});
