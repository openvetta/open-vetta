import { describe, expect, it } from "vitest";
import { openCanvasTab } from "../src/canvas/open-canvas-tab";

/** 模拟宿主面板：只记录面板翻开那一刻的宽度与打开参数。 */
function fakePanel() {
	const state: {
		width: number | "max";
		widthWhenOpened: number | "max" | null;
		widthOptions: unknown;
		opened: { tabId: string; options?: unknown } | null;
	} = { width: 360, widthWhenOpened: null, widthOptions: undefined, opened: null };
	return {
		state,
		ui: {
			setActivityPanelWidth(width: number | "max", options?: unknown) {
				state.width = width;
				state.widthOptions = options;
			},
			openActivityTab(tabId: string, options?: unknown) {
				state.widthWhenOpened = state.width;
				state.opened = { tabId, options };
			},
		},
	};
}

describe("openCanvasTab", () => {
	it("面板翻开那一刻已经是全宽，一步滑到最终宽度", () => {
		const { state, ui } = fakePanel();
		openCanvasTab(ui);
		expect(state.widthWhenOpened).toBe("max");
		expect(state.opened).toEqual({ tabId: "canvas", options: { width: "max" } });
	});

	it("带上会话 cwd 时按该会话的面板打开", () => {
		const { state, ui } = fakePanel();
		openCanvasTab(ui, "/repo");
		expect(state.opened).toEqual({ tabId: "canvas", options: { width: "max", cwd: "/repo" } });
	});

	// 工具在后台会话里建好设计时，宽度与打开都要带上会话，宿主才能把它们一起推迟。
	it("工具替会话打开时，宽度与打开都带上会话 id", () => {
		const { state, ui } = fakePanel();
		openCanvasTab(ui, { cwd: "/repo", sessionId: "session-b" });
		expect(state.widthOptions).toEqual({ sessionId: "session-b" });
		expect(state.opened).toEqual({ tabId: "canvas", options: { width: "max", cwd: "/repo", sessionId: "session-b" } });
	});

	it("用户点击触发的打开不带会话，宽度照常立即生效", () => {
		const { state, ui } = fakePanel();
		openCanvasTab(ui);
		expect(state.widthOptions).toBeUndefined();
	});
});
