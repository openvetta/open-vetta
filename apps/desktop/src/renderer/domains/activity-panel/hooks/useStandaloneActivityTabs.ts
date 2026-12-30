import type { TabBarItem } from "@shared/components/ui/tab-bar";
import type { ActivityTabKey } from "@shared/lib/project-profile";
import {
	resolveStandaloneView,
	type StandaloneAddableTab,
	standaloneActivityByScopeAtom,
	standaloneActivityHostAtom,
} from "@shared/store/standalone-activity-atoms";
import { useAtomValue, useSetAtom } from "jotai";
import { useLayoutEffect, useMemo } from "react";

export interface StandaloneActivityTabs {
	/** 这个页面有没有独立模式（只有会话页有）。 */
	readonly available: boolean;
	readonly enabled: boolean;
	readonly keys: ReadonlySet<ActivityTabKey>;
	readonly active: ActivityTabKey | null;
}

/** 面板一侧的独立模式：上报可用、可添加的标签卡，读回本会话的布局。 */
export function useStandaloneActivityTabs({
	scope,
	workspaceId,
	tabItems,
	restorableTabs,
	availablePluginTabs,
}: {
	scope: string | null;
	workspaceId: string;
	tabItems: readonly TabBarItem<ActivityTabKey>[];
	restorableTabs: readonly StandaloneAddableTab[];
	availablePluginTabs: readonly StandaloneAddableTab[];
}): StandaloneActivityTabs {
	const byScope = useAtomValue(standaloneActivityByScopeAtom);
	const setHost = useSetAtom(standaloneActivityHostAtom);
	const state = scope ? byScope.get(scope) : undefined;

	// 布局前上报：顶栏标签、会话列的显隐与面板内容在同一帧切换。
	useLayoutEffect(() => {
		if (!scope) return;
		const host = { scope, workspaceId, tabs: tabItems, offBar: [...restorableTabs, ...availablePluginTabs] };
		setHost(host);
		return () => setHost((current) => (current === host ? null : current));
	}, [availablePluginTabs, restorableTabs, scope, setHost, tabItems, workspaceId]);

	return useMemo(() => {
		const view = resolveStandaloneView(state, tabItems);
		return {
			available: scope !== null,
			enabled: view.enabled,
			keys: new Set(view.tabs.map((tab) => tab.key)),
			active: view.active,
		};
	}, [scope, state, tabItems]);
}
