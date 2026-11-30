import type { PluginActivityTabContribution, PluginContext } from "@vetta-org/plugin-sdk";
import { describe, expect, it, vi } from "vitest";

const runtime = vi.hoisted(() => ({ publishPromptAttachment: vi.fn(), dispose: vi.fn() }));
vi.mock("@xyflow/react/dist/style.css", () => ({}));
vi.mock("../src/styles/index.css", () => ({}));
vi.mock("../src/plugin/runtime", () => ({ ContentCreationPluginRuntime: { create: async () => runtime } }));
vi.mock("../src/plugin/tools", () => ({ registerContentCreationTools: () => {} }));
vi.mock("../src/panel/ContentCreationPanel", () => ({ ContentCreationPanel: () => null }));
vi.mock("../src/plugin/ContentRunApprovalDialog", () => ({ ContentRunApprovalDialog: () => null }));
vi.mock("../src/settings/SettingsView", () => ({ ContentSettingsView: () => null }));

import plugin from "../src";

describe("内容创作工作台的宽度", () => {
	// 宽度按标签卡记：工作台声明默认拉满，用户拖过就以用户为准，也不会带到待办这类普通卡上。
	// 不能在每次激活时调 setActivityPanelWidth：那样会冲掉用户在这张卡上拖出的宽度。
	it("注册时声明默认拉满，不在激活时强行改宽度", async () => {
		const tabs: PluginActivityTabContribution[] = [];
		// 面板宽度是用户在这张卡上拖出来的值；setActivityPanelWidth 会像宿主一样改写它。
		const panel: { width: number | "max" } = { width: 480 };
		const ctx = {
			ui: {
				registerActivityTab: (tab: PluginActivityTabContribution) => tabs.push(tab),
				registerWorkspaceView: () => {},
				registerGlobalSlot: () => {},
				setActivityPanelWidth: (width: number | "max") => {
					panel.width = width;
				},
			},
		} as unknown as PluginContext;

		await plugin.activate(ctx);

		expect(tabs.find((tab) => tab.id === "workspace")?.defaultWidth).toBe("max");
		expect(panel.width).toBe(480);
	});
});
