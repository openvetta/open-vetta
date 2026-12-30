import { TabBar } from "@shared/components/ui/tab-bar";
import type { ActivityTabKey } from "@shared/lib/project-profile";
import { ActivityStandaloneButton } from "@vetta-org/theme-ui/activity";
import { ActivityPanel as ActivityPanelPrimitive } from "@vetta-org/theme-ui/activity/ActivityPanel";
import { type ComponentType, useLayoutEffect, useRef } from "react";
import { useTranslation } from "react-i18next";
import { useDockedContentReady } from "../../hooks/useDockedContentReady";
import { useDockedOutlet } from "../../hooks/useDockedOutlet";
import { PluginTabPicker } from "../PluginTabPicker";
import { ActivityTabSurface } from "./ActivityTabSurface";
import type { ActivityPanelFrameProps } from "./ActivityPanelFrame";
import type { ActivityPanelActions, ActivityPanelModel } from "./types";

interface ActivityPanelViewProps {
	actions: ActivityPanelActions;
	Frame: ComponentType<ActivityPanelFrameProps>;
	model: ActivityPanelModel;
}

export function ActivityPanelView({
	actions,
	Frame,
	model,
}: ActivityPanelViewProps): JSX.Element {
	const { t } = useTranslation("project");
	const removeLabel = t("tabPicker.hideTab");
	// A closed docked panel must not keep its measurement-heavy visual tree alive.
	// Floating tabs are independent windows and remain mounted below.
	const renderDockedPanel = model.isOpen;
	// Let the dock's entrance finish before mounting expensive content such as lazy plugin tabs.
	const surfaceRef = useRef<HTMLDivElement>(null);
	const dockedContentReady = useDockedContentReady(
		// 独立模式切回分栏时内容已经在场，直接搬回来；等滑出过渡会先卸载，丢掉里面的状态。
		model.isOpen || model.standalone.enabled,
		model.narrowSheet, surfaceRef);
	const mountDockedContent = renderDockedPanel && dockedContentReady;
	const tabBar =
		renderDockedPanel &&
		(model.tabItems.length > 0 || model.floatingTabs.length > 0 || model.showTabPicker) ? (
				<TabBar
					className="min-w-0 flex-1"
					items={model.tabItems}
					activateOnFileDragHover
					listRef={model.mainTabListRef}
					value={model.activeTab}
					onChange={actions.onTabChange}
					onTabDragStart={model.narrowSheet ? undefined : actions.onTabDragStart}
					onTabDragMove={model.narrowSheet ? undefined : actions.onTabDragMove}
					onTabDragEnd={model.narrowSheet ? undefined : actions.onTabDragEnd}
					suppressLayoutAnimation={model.isResizing}
					onRemove={model.knowledgeHistory ? undefined : actions.onRemoveTab}
					removeLabel={removeLabel}
					onReorder={model.knowledgeHistory ? undefined : actions.onReorderTabs}
					onOverflowChange={model.knowledgeHistory ? undefined : actions.onOverflowChange}
				/>
			) : null;

	const tabPicker = renderDockedPanel && model.showTabPicker ? (
				<PluginTabPicker
					hiddenTabs={model.restorableTabs}
					onRestore={actions.onRestoreTab}
					overflowTabs={model.overflowTabs}
					onSelectOverflow={(key) => actions.onTabChange(key as ActivityTabKey)}
					availablePluginTabs={model.availablePluginTabs}
					onAttachPlugin={actions.onAttachPluginTab}
				/>
			) : null;
	const [dockedOutlet, registerDockedOutlet] = useDockedOutlet();
	const [standaloneOutlet, registerStandaloneOutlet] = useDockedOutlet();
	const { standalone } = model;
	const canEnterStandalone = standalone.available && model.tabItems.some((item) => item.key === model.activeTab);
	const standaloneButton = canEnterStandalone ? (
		<ActivityStandaloneButton
			label={t("standalone.enter")}
			onClick={() => actions.onEnterStandalone(model.activeTab)}
		/>
	) : null;
	const stageRef = useRef<HTMLDivElement>(null);
	/** 拖着进入独立模式时面板左缘的位置：内容从这里接着铺开，手上的动作不断。 */
	const pulledFromRef = useRef<number | null>(null);
	const enterByPull = () => {
		pulledFromRef.current = surfaceRef.current?.getBoundingClientRect().left ?? null;
		actions.onResizeCancel();
		actions.onEnterStandalone(model.activeTab);
	};
	useLayoutEffect(() => {
		const from = pulledFromRef.current;
		pulledFromRef.current = null;
		const stage = stageRef.current;
		if (!standalone.enabled || from === null || !stage) return;
		if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) return;
		const inset = Math.max(0, from - stage.getBoundingClientRect().left);
		stage.animate?.([{ clipPath: `inset(0 0 0 ${inset}px)` }, { clipPath: "inset(0)" }], {
			duration: 280,
			easing: "cubic-bezier(0.22, 1, 0.36, 1)",
		});
	}, [standalone.enabled]);

	const panelBody = renderDockedPanel ? (
		<>
			{tabBar || tabPicker || standaloneButton ? (
				<ActivityPanelPrimitive.Header>
					{tabBar}
					{standaloneButton}
					{tabPicker}
				</ActivityPanelPrimitive.Header>
			) : null}
			<Frame>
				<ActivityPanelPrimitive.Body ref={model.panelRef}>
					<div ref={registerDockedOutlet} className="flex min-h-0 flex-1 flex-col" data-resize-pin="start" />
				</ActivityPanelPrimitive.Body>
			</Frame>
		</>
	) : null;

	return (
		<>
			<ActivityPanelPrimitive.Root
				isOpen={model.isOpen}
				isResizing={model.isResizing}
				width={model.width}
				minWidth={model.minWidth}
				maxWidth={model.maxWidth}
				onOpenChange={(open) => {
					if (!open) actions.onClose();
				}}
				onResizeStart={actions.onResizeStart}
				onResize={actions.onResize}
				onResizeEnd={actions.onResizeEnd}
				onResizeReset={actions.onResizeReset}
				onPullPastMax={canEnterStandalone ? enterByPull : undefined}
			>
				<ActivityPanelPrimitive.Desktop
					present={!model.narrowSheet}
					data-activity-panel-dock={model.isOpen ? "open" : "closed"}
				>
					<ActivityPanelPrimitive.Surface ref={surfaceRef}>
						{panelBody}
						<ActivityPanelPrimitive.ResizeHandle
							pullHint={canEnterStandalone ? t("standalone.pullHint") : undefined}
						/>
					</ActivityPanelPrimitive.Surface>
				</ActivityPanelPrimitive.Desktop>
				<ActivityPanelPrimitive.Sheet present={model.bottomSheet}>
					{panelBody}
				</ActivityPanelPrimitive.Sheet>
			</ActivityPanelPrimitive.Root>
			{standalone.enabled && (
				// 盖住会话列，由 DefaultChatView 的内容行定位；会话在前台时藏起但不卸载。
				// 顶栏的胶囊下缘在 44px，内容从 52px（顶栏底边）开始，中间留 8px，不贴在一起。
				<div
					ref={stageRef}
					data-activity-standalone-stage=""
					className={
						standalone.active !== null
							? "absolute inset-0 z-10 flex min-w-0 flex-col [[data-header-overlay=true]_&]:top-13"
							: "hidden"
					}
				>
					{/* 与顶栏标签连成一整块：不画边线，底色取页面底色而不是面板色。 */}
					<Frame className="rounded-none border-0 bg-background [--activity-surface:var(--background)]">
						<div ref={registerStandaloneOutlet} className="flex min-h-0 flex-1 flex-col" />
					</Frame>
				</div>
			)}
			{model.dockPreviewBounds && (
				<div
					aria-hidden
					className="pointer-events-none fixed z-30 rounded-t-lg border border-primary/50 bg-primary/10"
					style={{
						left: model.dockPreviewBounds.left,
						top: model.dockPreviewBounds.top,
						width: model.dockPreviewBounds.width,
						height: model.dockPreviewBounds.height,
					}}
				/>
			)}
			{model.mountedTabs.map((tab) => {
				const floating = model.floatingTabs.find((placement) => placement.key === tab.id) ?? null;
				const isStandalone = standalone.keys.has(tab.id as ActivityTabKey);
				if (!mountDockedContent && floating === null && !isStandalone) return null;
				return (
					<ActivityTabSurface
						key={`${model.workspaceId}:${tab.id}`}
						actions={actions}
						outlet={isStandalone ? standaloneOutlet : dockedOutlet}
						Frame={Frame}
						floating={floating}
						isSelected={
							floating === null && tab.id === (isStandalone ? standalone.active : model.activeTab)
						}
						isStandaloneMode={standalone.enabled}
						removeLabel={removeLabel}
						tab={tab}
					/>
				);
			})}
		</>
	);
}
