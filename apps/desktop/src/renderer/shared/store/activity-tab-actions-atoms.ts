import type { ActivityTabKey } from "@shared/lib/project-profile";
import { atom } from "jotai";
import { activityPanelOpenAtom, activityPanelTabByProjectAtom, setActivityPanelWidthTabAtom } from "./activity-atoms";
import {
	addStandaloneTab,
	standaloneActivityActiveAtom,
	standaloneActivityHostAtom,
	standaloneModeAtom,
	updateStandaloneActivityAtom,
} from "./standalone-activity-atoms";

export interface OpenActivityTabInput {
	readonly workspaceId: string;
	readonly key: ActivityTabKey;
	/**
	 * 分栏里打开时立刻按这张卡定面板宽度，与翻开面板落在同一帧，面板一步以最终宽度滑出。
	 * 只给前台工作空间用：面板宽度由前台面板的选中卡决定。
	 */
	readonly syncWidth?: boolean;
	/**
	 * 独立模式下是否切到这张标签，默认是。不是用户点出来的（插件在回合中途自己打开）传 false：
	 * 标签照样加上，但不把正在看的对话换走。
	 */
	readonly focus?: boolean;
}

/**
 * 「打开某张标签卡」的唯一入口：链接、端口预览、文件徽标、后台任务角标、蜂群卡片、插件都走它。
 * 分栏时展开右侧面板并选中；独立模式没有右侧面板，成为顶栏里的一张标签。
 */
export const openActivityTabAtom = atom(
	null,
	(get, set, { workspaceId, key, syncWidth, focus = true }: OpenActivityTabInput) => {
		// 独立模式也写选中记录：面板据此把收起的标签卡恢复上栏，回到分栏时停在同一张。
		set(activityPanelTabByProjectAtom, (previous) => new Map(previous).set(workspaceId, key));
		if (get(standaloneModeAtom) && get(standaloneActivityHostAtom)?.workspaceId === workspaceId) {
			set(updateStandaloneActivityAtom, (state) => addStandaloneTab(state, key, focus));
			return;
		}
		if (syncWidth) set(setActivityPanelWidthTabAtom, key);
		set(activityPanelOpenAtom, true);
	},
);

/** 分栏 → 独立模式：右侧面板收掉，当前这张成为会话旁边的标签；上次开过的标签一并恢复。 */
export const enterStandaloneModeAtom = atom(null, (_get, set, key: ActivityTabKey) => {
	set(updateStandaloneActivityAtom, (state) => ({ ...addStandaloneTab(state, key, true), enabled: true }));
});

/** 独立模式 → 分栏：右侧面板回来，停在刚才看的那张。 */
export const exitStandaloneModeAtom = atom(null, (get, set) => {
	const host = get(standaloneActivityHostAtom);
	const active = get(standaloneActivityActiveAtom);
	if (!host) return;
	if (active) set(activityPanelTabByProjectAtom, (previous) => new Map(previous).set(host.workspaceId, active));
	set(updateStandaloneActivityAtom, (state) => ({ ...state, enabled: false }));
	set(activityPanelOpenAtom, true);
});
