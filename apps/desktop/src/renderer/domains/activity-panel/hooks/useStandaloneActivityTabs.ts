import type { TabBarItem } from "@shared/components/ui/tab-bar";
import type { ActivityTabKey } from "@shared/lib/project-profile";
import { enterStandaloneActivityTabAtom } from "@shared/store/atoms";
import {
	resolveStandaloneView,
	standaloneActivityByScopeAtom,
	standaloneActivityHostAtom,
} from "@shared/store/standalone-activity-atoms";
import { useAtomValue, useSetAtom } from "jotai";
import { useLayoutEffect, useMemo } from "react";

export interface StandaloneActivityTabs {
	readonly available: boolean;
	readonly keys: ReadonlySet<ActivityTabKey>;
	readonly active: ActivityTabKey | null;
	readonly enter: (key: ActivityTabKey) => void;
}

/** 面板一侧的独立模式：上报可用的标签卡，读回本会话哪些卡被放大。 */
export function useStandaloneActivityTabs({
	scope,
	workspaceId,
	tabItems,
}: {
	scope: string | null;
	workspaceId: string;
	tabItems: readonly TabBarItem<ActivityTabKey>[];
}): StandaloneActivityTabs {
	const byScope = useAtomValue(standaloneActivityByScopeAtom);
	const setHost = useSetAtom(standaloneActivityHostAtom);
	const enter = useSetAtom(enterStandaloneActivityTabAtom);
	const state = scope ? byScope.get(scope) : undefined;

	// 布局前上报：顶栏标签、会话列的显隐与面板内容在同一帧切换。
	useLayoutEffect(() => {
		if (!scope) return;
		const host = { scope, workspaceId, tabs: tabItems };
		setHost(host);
		return () => setHost((current) => (current === host ? null : current));
	}, [scope, setHost, tabItems, workspaceId]);

	return useMemo(() => {
		const view = resolveStandaloneView(state, tabItems);
		return {
			available: scope !== null,
			keys: new Set(view.tabs.map((tab) => tab.key)),
			active: view.active,
			enter,
		};
	}, [enter, scope, state, tabItems]);
}
