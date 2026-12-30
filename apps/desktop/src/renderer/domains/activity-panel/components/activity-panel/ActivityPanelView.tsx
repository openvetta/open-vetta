import { TabBar } from "@shared/components/ui/tab-bar";
import type { ActivityTabKey } from "@shared/lib/project-profile";
import { ActivityStandaloneButton } from "@vetta-org/theme-ui/activity";
import { ActivityPanel as ActivityPanelPrimitive } from "@vetta-org/theme-ui/activity/ActivityPanel";
import { type ComponentType, useRef } from "react";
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
	const dockedContentReady = useDockedContentReady(model.isOpen, model.narrowSheet, surfaceRef);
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
	const dockCovered = standalone.active !== null;
	const standaloneButton =
		standalone.available && model.tabItems.some((item) => item.key === model.activeTab) ? (
			<ActivityStandaloneButton
				label={t("standalone.enter")}
				onClick={() => actions.onEnterStandalone(model.activeTab)}
			/>
		) : null;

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
			>
				<ActivityPanelPrimitive.Desktop
					present={!model.narrowSheet}
					className={dockCovered ? "invisible" : undefined}
					inert={dockCovered}
					data-activity-panel-dock={model.isOpen ? "open" : "closed"}
				>
					<ActivityPanelPrimitive.Surface ref={surfaceRef}>
						{panelBody}
						<ActivityPanelPrimitive.ResizeHandle />
					</ActivityPanelPrimitive.Surface>
				</ActivityPanelPrimitive.Desktop>
				<ActivityPanelPrimitive.Sheet present={model.bottomSheet && !dockCovered}>
					{panelBody}
				</ActivityPanelPrimitive.Sheet>
			</ActivityPanelPrimitive.Root>
			{standalone.keys.size > 0 && (
				// 盖住整行（会话列与停靠面板），由 DefaultChatView 的内容行定位；会话在前台时藏起但不卸载。
				<div
					data-activity-standalone-stage=""
					className={
						dockCovered
							? "absolute inset-0 z-10 flex min-w-0 flex-col [[data-header-overlay=true]_&]:top-11"
							: "hidden"
					}
				>
					{/* 四边都贴着窗口或侧边栏，只留顶栏下面那条分界线。 */}
					<Frame className="rounded-none border-l-0">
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
						isCovered={!isStandalone && dockCovered}
						removeLabel={removeLabel}
						tab={tab}
					/>
				);
			})}
		</>
	);
}
