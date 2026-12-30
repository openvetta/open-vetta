import type { ActivityTabKey } from "@shared/lib/project-profile";
import { atom } from "jotai";
import { activityPanelOpenAtom, activityPanelTabByProjectAtom, setActivityPanelWidthTabAtom } from "./activity-atoms";

export interface OpenActivityTabInput {
	readonly workspaceId: string;
	readonly key: ActivityTabKey;
	/**
	 * 停靠打开时立刻按这张卡定面板宽度，与翻开面板落在同一帧，面板一步以最终宽度滑出。
	 * 只给前台工作空间用：面板宽度由前台面板的选中卡决定。
	 */
	readonly syncWidth?: boolean;
}

/** 「打开某张标签卡」的唯一入口：链接、端口预览、文件徽标、后台任务角标、蜂群卡片、插件都走它。 */
export const openActivityTabAtom = atom(null, (_get, set, { workspaceId, key, syncWidth }: OpenActivityTabInput) => {
	set(activityPanelTabByProjectAtom, (previous) => new Map(previous).set(workspaceId, key));
	if (syncWidth) set(setActivityPanelWidthTabAtom, key);
	set(activityPanelOpenAtom, true);
});
