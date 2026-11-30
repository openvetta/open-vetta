import type { PluginActivityTabContribution, PluginContext } from "@vetta-org/plugin-sdk";
import { describe, expect, it, vi } from "vitest";

vi.mock("../src/provider/remotion-provider", () => ({ createRemotionProvider: () => ({}) }));
vi.mock("../src/tools/render-tool", () => ({ registerRenderTool: () => {} }));

import plugin from "../src";

describe("Remotion Studio 标签卡宽度", () => {
	// 宽度按标签卡记：Studio 声明默认拉满，用户拖过就以用户为准，也不会带到待办这类普通卡上。
	// 不能在每次激活时调 setActivityPanelWidth：那样会冲掉用户在这张卡上拖出的宽度。
	it("注册时声明默认拉满，不在激活时强行改宽度", () => {
		const tabs: PluginActivityTabContribution[] = [];
		// 面板宽度是用户在这张卡上拖出来的值；setActivityPanelWidth 会像宿主一样改写它。
		const panel: { width: number | "max" } = { width: 480 };
		const ctx = {
			ui: {
				registerActivityTab: (tab: PluginActivityTabContribution) => tabs.push(tab),
				setActivityPanelWidth: (width: number | "max") => {
					panel.width = width;
				},
			},
			media: { registerProvider: () => {} },
		} as unknown as PluginContext;

		plugin.activate(ctx);

		expect(tabs.find((tab) => tab.id === "studio")?.defaultWidth).toBe("max");
		expect(panel.width).toBe(480);
	});
});
