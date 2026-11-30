import type { PluginUiApi } from "@vetta-org/plugin-sdk";
import { CANVAS_TAB_ID } from "../tab-ids";

/** 画布替谁打开：会话 cwd 决定写到哪个项目的标签栏，sessionId 决定是否在用户眼前打开。 */
export interface CanvasTabTarget {
	readonly cwd: string;
	/**
	 * 工具 handler 传触发会话的 id。那个会话不是用户正在看的会话时，宿主只把画布上到
	 * 它的标签栏，等用户切过去再打开，不在用户眼前打开面板、改宽度（Plugin API 2.14.0）。
	 * 用户在前台点按钮触发的打开不传。
	 */
	readonly sessionId?: string;
}

/**
 * 以拉满的宽度翻开画布标签卡。
 *
 * `openActivityTab` 的 `width` 只在标签卡首次 attach 时生效，而画布 Tab 通常早被
 * `setActivityTabVisible` 亮出来了，那次请求会被丢掉：面板先按旧宽度滑出，等滑完
 * 画布挂载、自己再要一次 max，整块又猛地拉宽——体感上是半路「蹲一下」。所以先写
 * 宽度再开面板，两次写入落在同一帧里，面板一步就以最终宽度滑出来。
 */
export function openCanvasTab(
	ui: Pick<PluginUiApi, "openActivityTab" | "setActivityPanelWidth">,
	target?: CanvasTabTarget | string,
): void {
	const resolved = typeof target === "string" ? { cwd: target } : target;
	const sessionId = resolved?.sessionId;
	if (sessionId) ui.setActivityPanelWidth("max", { sessionId });
	else ui.setActivityPanelWidth("max");
	ui.openActivityTab(CANVAS_TAB_ID, {
		width: "max",
		...(resolved ? { cwd: resolved.cwd } : {}),
		...(sessionId ? { sessionId } : {}),
	});
}
