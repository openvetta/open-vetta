import type { ActivityTabKey } from "@shared/lib/project-profile";
import { atom } from "jotai";
import {
	activityPanelOpenAtom,
	activityPanelTabByProjectAtom,
	floatingActivityTabsByProjectAtom,
	setActivityPanelWidthTabAtom,
} from "./activity-atoms";
import {
	EMPTY_STANDALONE_ACTIVITY,
	enterStandalone,
	leaveStandalone,
	standaloneActivityByScopeAtom,
	standaloneActivityHostAtom,
	standaloneActivityViewAtom,
} from "./standalone-activity-atoms";

export interface OpenActivityTabInput {
	readonly workspaceId: string;
	readonly key: ActivityTabKey;
	/**
	 * 停靠打开时立刻按这张卡定面板宽度，与翻开面板落在同一帧，面板一步以最终宽度滑出。
	 * 只给前台工作空间用：面板宽度由前台面板的选中卡决定。
	 */
	readonly syncWidth?: boolean;
}

/**
 * 「打开某张标签卡」的唯一入口：链接、端口预览、文件徽标、后台任务角标、蜂群卡片、插件都走它。
 *
 * - 目标已经在独立模式：切到它的顶栏标签，不动停靠面板。
 * - 前台正是别的独立标签：停靠面板被盖住，打开了也看不见，所以目标也进独立模式。
 * - 其余：展开停靠面板并选中。
 */
export const openActivityTabAtom = atom(null, (get, set, { workspaceId, key, syncWidth }: OpenActivityTabInput) => {
	const host = get(standaloneActivityHostAtom);
	if (host?.workspaceId === workspaceId) {
		const map = get(standaloneActivityByScopeAtom);
		const state = map.get(host.scope) ?? EMPTY_STANDALONE_ACTIVITY;
		if (state.keys.includes(key)) {
			set(standaloneActivityByScopeAtom, new Map(map).set(host.scope, enterStandalone(state, key)));
			return;
		}
		const floating = get(floatingActivityTabsByProjectAtom)
			.get(workspaceId)
			?.some((tab) => tab.key === key);
		if (get(standaloneActivityViewAtom).active !== null && !floating) {
			// 选中记录照写：面板据此把被隐藏的标签卡恢复上栏。
			set(activityPanelTabByProjectAtom, (previous) => new Map(previous).set(workspaceId, key));
			set(standaloneActivityByScopeAtom, new Map(map).set(host.scope, enterStandalone(state, key)));
			return;
		}
	}
	set(activityPanelTabByProjectAtom, (previous) => new Map(previous).set(workspaceId, key));
	if (syncWidth) set(setActivityPanelWidthTabAtom, key);
	set(activityPanelOpenAtom, true);
});

/** 把停靠的标签卡放大成独立标签。 */
export const enterStandaloneActivityTabAtom = atom(null, (get, set, key: ActivityTabKey) => {
	const host = get(standaloneActivityHostAtom);
	if (!host) return;
	set(standaloneActivityByScopeAtom, (previous) =>
		new Map(previous).set(host.scope, enterStandalone(previous.get(host.scope) ?? EMPTY_STANDALONE_ACTIVITY, key)),
	);
});

/** 关闭独立标签：标签卡回到停靠面板原来的位置并选中，不是从面板移除。 */
export const leaveStandaloneActivityTabAtom = atom(null, (get, set, key: ActivityTabKey) => {
	const host = get(standaloneActivityHostAtom);
	if (!host) return;
	set(standaloneActivityByScopeAtom, (previous) => {
		const next = new Map(previous);
		const state = leaveStandalone(previous.get(host.scope) ?? EMPTY_STANDALONE_ACTIVITY, key);
		if (state.keys.length === 0) next.delete(host.scope);
		else next.set(host.scope, state);
		return next;
	});
	set(activityPanelTabByProjectAtom, (previous) => new Map(previous).set(host.workspaceId, key));
});
