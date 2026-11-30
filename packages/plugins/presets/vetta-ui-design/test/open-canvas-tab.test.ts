import { describe, expect, it, vi } from "vitest";
import { openCanvasTab } from "../src/canvas/open-canvas-tab";

describe("openCanvasTab", () => {
	// 宽度按标签卡记：画布注册时声明默认拉满，这里不能再改面板宽度，否则会冲掉用户在画布上拖出的宽度。
	it("只翻开画布，不改面板宽度", () => {
		const openActivityTab = vi.fn();
		const setActivityPanelWidth = vi.fn();
		openCanvasTab({ openActivityTab, setActivityPanelWidth } as never);
		expect(openActivityTab).toHaveBeenCalledWith("canvas", { width: "max" });
		expect(setActivityPanelWidth).not.toHaveBeenCalled();
	});

	it("带上会话 cwd 时按该会话的面板打开", () => {
		const openActivityTab = vi.fn();
		openCanvasTab({ openActivityTab }, "/repo");
		expect(openActivityTab).toHaveBeenCalledWith("canvas", { width: "max", cwd: "/repo" });
	});

	// 工具在后台会话里建好设计时，打开请求要带上会话，宿主才能只上栏、不在用户眼前打开。
	it("工具替会话打开时带上会话 id", () => {
		const openActivityTab = vi.fn();
		openCanvasTab({ openActivityTab }, { cwd: "/repo", sessionId: "session-b" });
		expect(openActivityTab).toHaveBeenCalledWith("canvas", { width: "max", cwd: "/repo", sessionId: "session-b" });
	});
});
