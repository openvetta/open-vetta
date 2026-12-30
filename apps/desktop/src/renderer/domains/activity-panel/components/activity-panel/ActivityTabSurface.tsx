import { TabBar } from "@shared/components/ui/tab-bar";
import type { ActivityTabKey } from "@shared/lib/project-profile";
import type { FloatingActivityTabPlacement } from "@shared/store/atoms";
import { FloatingActivityTabView } from "@vetta-org/theme-ui/activity/FloatingActivityTabView";
import { type ComponentType, type JSX, memo, Suspense, useCallback, useEffect, useLayoutEffect, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import { ActivityTabActivationContextProvider, ActivityTabLayoutContextProvider } from "../../registry/activation-context";
import type { ResolvedActivityTab } from "../../registry/types";
import type { ActivityPanelFrameProps } from "./ActivityPanelFrame";
import type { ActivityPanelActions } from "./types";

export interface ActivityTabSurfaceProps {
	actions: ActivityPanelActions;
	/** 内容落在哪个容器：停靠面板或独立模式舞台。 */
	outlet: HTMLDivElement | null;
	Frame: ComponentType<ActivityPanelFrameProps>;
	floating: FloatingActivityTabPlacement | null;
	/** 是否是所在容器里被选中的那张。 */
	isSelected: boolean;
	/** 页面是否处于独立模式；没被放进顶栏的标签卡也算，浮窗除外。 */
	isStandaloneMode: boolean;
	removeLabel: string;
	tab: ResolvedActivityTab;
}

export const ActivityTabSurface = memo(function ActivityTabSurface({
	actions,
	outlet,
	Frame,
	floating,
	isSelected,
	isStandaloneMode,
	removeLabel,
	tab,
}: ActivityTabSurfaceProps): JSX.Element {
	const [contentHost] = useState(() => {
		const host = document.createElement("div");
		host.className = "flex min-h-0 flex-1 flex-col";
		host.dataset.activityTabContent = tab.id;
		return host;
	});
	const attachContentHost = useCallback(
		(node: HTMLDivElement | null): void => {
			if (node && contentHost.parentElement !== node) node.appendChild(contentHost);
		},
		[contentHost],
	);

	useLayoutEffect(() => () => contentHost.remove(), [contentHost]);
	const floatingKey = floating?.key;
	useEffect(() => {
		if (!floatingKey) return;
		const focus = (): void => actions.onFloatingTabFocus(floatingKey);
		contentHost.addEventListener("pointerdown", focus);
		return () => contentHost.removeEventListener("pointerdown", focus);
	}, [actions.onFloatingTabFocus, contentHost, floatingKey]);

	const Content = tab.definition.component;
	// 标签、角标变化只该重画 tab 栏，不该带着已挂载的内容整棵重渲。
	const content = useMemo(
		() => (
			<Suspense fallback={null}>
				<Content />
			</Suspense>
		),
		[Content],
	);
	const active = floating !== null || isSelected;
	const contentPortal = createPortal(
		<ActivityTabLayoutContextProvider value={floating ? "floating" : isStandaloneMode ? "standalone" : "docked"}>
			<ActivityTabActivationContextProvider value={active}>{content}</ActivityTabActivationContextProvider>
		</ActivityTabLayoutContextProvider>,
		contentHost,
		`activity-tab-content:${tab.id}`,
	);
	if (floating) {
		const tabItem = {
			key: tab.id as ActivityTabKey,
			label: tab.label,
			icon: tab.icon,
			badge: tab.badge,
			removable: tab.removable,
		};
		const floatingTabBar = (
			<TabBar
				className="min-w-0 flex-1"
				items={[tabItem]}
				value={tabItem.key}
				onChange={() => actions.onFloatingTabFocus(tabItem.key)}
				onRemove={tab.removable ? actions.onRemoveTab : undefined}
				removeLabel={removeLabel}
				onTabDragStart={actions.onFloatingTabDragStart}
				onTabDragMove={actions.onFloatingTabDragMove}
				onTabDragEnd={actions.onFloatingTabDragEnd}
			/>
		);
		return (
			<>
				{contentPortal}
				<FloatingActivityTabView
					Frame={Frame}
					rect={floating}
					zIndex={40 + floating.zIndex}
					tabBar={floatingTabBar}
					onFocus={() => actions.onFloatingTabFocus(tabItem.key)}
					onResize={(delta) => actions.onFloatingResize(tabItem.key, delta)}
					onResizeEnd={() => actions.onFloatingResizeEnd(tabItem.key)}
				>
					<div ref={attachContentHost} className="flex min-h-0 flex-1 flex-col" />
				</FloatingActivityTabView>
			</>
		);
	}

	return (
		<>
			{contentPortal}
			{outlet
				? createPortal(
						<div
							ref={attachContentHost}
							className={isSelected ? "flex min-h-0 flex-1 flex-col" : "hidden"}
						/>,
						outlet,
						`activity-tab-docked:${tab.id}`,
					)
				: null}
		</>
	);
});
