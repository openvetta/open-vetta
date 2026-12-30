import type { ActivityTabKey } from "@shared/lib/project-profile";
import { atom } from "jotai";
import type { ReactNode } from "react";

/**
 * 独立模式：活动面板的标签卡占满主内容区，与会话并列成为顶栏标签。
 *
 * 按**会话**记忆（面板其余状态按工作空间，同项目的会话共用）：切到别的会话是普通布局，
 * 切回来恢复原样。只存内存，重启后回到普通布局。
 */
export interface StandaloneActivityState {
	/** 顶栏里会话标签之后的顺序，即进入独立模式的先后。 */
	readonly keys: readonly ActivityTabKey[];
	/** 正在前台的标签卡；null 表示会话在前台。 */
	readonly active: ActivityTabKey | null;
}

export const EMPTY_STANDALONE_ACTIVITY: StandaloneActivityState = { keys: [], active: null };

/** 会话标识 → 独立模式状态。 */
export const standaloneActivityByScopeAtom = atom<ReadonlyMap<string, StandaloneActivityState>>(new Map());

export function enterStandalone(state: StandaloneActivityState, key: ActivityTabKey): StandaloneActivityState {
	if (state.active === key) return state;
	return { keys: state.keys.includes(key) ? state.keys : [...state.keys, key], active: key };
}

/** 关掉前台标签时落到它左边那一个，左边没有就回到会话。 */
export function leaveStandalone(state: StandaloneActivityState, key: ActivityTabKey): StandaloneActivityState {
	const index = state.keys.indexOf(key);
	if (index < 0) return state;
	return {
		keys: state.keys.filter((item) => item !== key),
		active: state.active === key ? (state.keys[index - 1] ?? null) : state.active,
	};
}

export interface StandaloneActivityTab {
	readonly key: ActivityTabKey;
	readonly label: string;
	readonly icon?: ReactNode;
	readonly badge?: number;
}

/** 挂载中的活动面板上报：哪个会话、哪个工作空间、有哪些标签卡此刻可用。 */
export interface StandaloneActivityHost {
	readonly scope: string;
	readonly workspaceId: string;
	readonly tabs: readonly StandaloneActivityTab[];
}

export const standaloneActivityHostAtom = atom<StandaloneActivityHost | null>(null);

export interface StandaloneActivityView {
	readonly tabs: readonly StandaloneActivityTab[];
	readonly active: ActivityTabKey | null;
}

const EMPTY_VIEW: StandaloneActivityView = { tabs: [], active: null };

/**
 * 实际显示的独立标签。记录里暂时不可用的卡（插件重载、待办清空）只是不显示，记录保留，
 * 恢复可用时原样回来；前台那张不可用时先显示会话。
 */
export function resolveStandaloneView(
	state: StandaloneActivityState | undefined,
	available: readonly StandaloneActivityTab[],
): StandaloneActivityView {
	if (!state || state.keys.length === 0) return EMPTY_VIEW;
	const tabs = state.keys.flatMap((key) => available.find((tab) => tab.key === key) ?? []);
	if (tabs.length === 0) return EMPTY_VIEW;
	return { tabs, active: tabs.some((tab) => tab.key === state.active) ? state.active : null };
}

export const standaloneActivityViewAtom = atom<StandaloneActivityView>((get) => {
	const host = get(standaloneActivityHostAtom);
	if (!host) return EMPTY_VIEW;
	return resolveStandaloneView(get(standaloneActivityByScopeAtom).get(host.scope), host.tabs);
});

/** 前台的独立标签；单独成 atom，角标之类的变化不会让会话页跟着重渲。 */
export const standaloneActivityActiveAtom = atom((get) => get(standaloneActivityViewAtom).active);
export const hasStandaloneActivityAtom = atom((get) => get(standaloneActivityViewAtom).tabs.length > 0);

/** 切换当前会话的前台标签；null 回到会话。 */
export const selectStandaloneActivityTabAtom = atom(null, (get, set, key: ActivityTabKey | null) => {
	const scope = get(standaloneActivityHostAtom)?.scope;
	const map = get(standaloneActivityByScopeAtom);
	const state = scope ? map.get(scope) : undefined;
	if (!scope || !state || state.active === key) return;
	if (key !== null && !state.keys.includes(key)) return;
	set(standaloneActivityByScopeAtom, new Map(map).set(scope, { ...state, active: key }));
});
