import { activeSessionAtom, mountedActivityWorkspacesAtom } from "@shared/store/atoms";
import { getDefaultStore } from "jotai";

/**
 * 插件「打开活动面板」这类抢焦点请求的归属判断。
 *
 * 面板的开合与宽度是全局的，选中的标签卡按工作空间记，而同时在跑的会话可能有好几个。
 * 工具 handler 在后台会话里调用 `openActivityTab` 时，如果照常执行，用户正在看的会话
 * 会被打开面板、切走标签卡、拉宽——这就是「乱抢活动面板」。
 *
 * - `foreground`：请求来自用户正在看的会话，照常打开。
 * - `background`：来自别的会话，只把标签卡上到那个会话的标签栏。用户之后切过去也不会
 *   自动展开——切换会话从不替用户打开面板，要不要看由用户自己点（插件可用 turn 卡引导）。
 * - `unspecified`：插件没说是哪个会话（用户点击、activate 重放、老插件），沿用原行为。
 */
export type ActivityTabRequestFocus = "foreground" | "background" | "unspecified";

/** 用户此刻看得见的运行时会话：挂载中的面板展示的会话；没有面板挂载时退回全局活动会话。 */
function readDisplayedRuntimeIds(): ReadonlySet<string> {
	const store = getDefaultStore();
	const mounted = store.get(mountedActivityWorkspacesAtom);
	if (mounted.length > 0) {
		return new Set(mounted.flatMap((workspace) => workspace.runtimeIds ?? []));
	}
	const runtimeId = store.get(activeSessionAtom)?.runtimeId;
	return new Set(runtimeId ? [runtimeId] : []);
}

export function classifyActivityTabRequest(sessionId: string | undefined): ActivityTabRequestFocus {
	if (sessionId === undefined) return "unspecified";
	return readDisplayedRuntimeIds().has(sessionId) ? "foreground" : "background";
}

export function assertActivityTabSessionId(sessionId: unknown): void {
	if (sessionId === undefined) return;
	if (typeof sessionId !== "string" || sessionId.trim().length === 0) {
		throw new Error("Activity tab sessionId must be a non-empty string");
	}
}
