import type { TabBarDragEvent, TabBarItem } from "@shared/components/ui/tab-bar";
import type { ActivityTabKey } from "@shared/lib/project-profile";
import type { FloatingActivityTabPlacement } from "@shared/store/atoms";
import type { ActivityWorkspace } from "@shared/workspace/activity-workspace";
import type { ConversationScenario } from "@vetta-org/plugin-sdk";
import type { RefObject } from "react";
import type { StandaloneActivityTabs } from "../../hooks/useStandaloneActivityTabs";
import type { ResolvedActivityTab } from "../../registry/types";
import type { ActivityTabBounds, ActivityTabPoint } from "../../services/floating-activity-tab";
import type { HiddenTabEntry } from "../PluginTabPicker";

export interface ActivityPanelProps {
	workspace: ActivityWorkspace;
	enablePluginTabs?: boolean;
	knowledgeHistory?: boolean;
	/** Host-selected static abilities. Omitted means every built-in contribution. */
	enabledBuiltinTabs?: readonly string[];
	pluginScenario?: ConversationScenario;
	/**
	 * 会话标识。给出时页面可以在分栏与独立模式之间切换，布局按它记忆；
	 * 不给（项目详情、新会话等没有会话的页面）则只有分栏。
	 */
	standaloneScope?: string | null;
}

export interface ActivityPanelModel {
	activeTab: ActivityTabKey;
	/** 已注册且未 attach 的插件 tab，供「+」菜单从可添加池挂入。 */
	availablePluginTabs: HiddenTabEntry[];
	bottomSheet: boolean;
	cwd: string | null;
	workspaceId: string;
	dockPreviewBounds: ActivityTabBounds | null;
	floatingTabs: readonly FloatingActivityTabPlacement[];
	isOpen: boolean;
	isResizing: boolean;
	knowledgeHistory: boolean;
	maxWidth: number;
	mainTabListRef: RefObject<HTMLDivElement | null>;
	minWidth: number;
	/** 独立模式：面板不再停靠在右侧（isOpen 恒为 false），keys 是顶栏里的标签卡，active 为 null 时会话在前台。 */
	standalone: StandaloneActivityTabs;
	/** 当前需挂载的 tab：激活项、浮动项、独立项及显式 keepAlive 项。 */
	mountedTabs: ResolvedActivityTab[];
	narrowSheet: boolean;
	overflowTabs: HiddenTabEntry[];
	panelRef: RefObject<HTMLDivElement | null>;
	restorableTabs: HiddenTabEntry[];
	showTabPicker: boolean;
	tabItems: TabBarItem<ActivityTabKey>[];
	width: number;
}

export interface ActivityPanelActions {
	onAttachPluginTab: (key: string) => void;
	onClose: () => void;
	onEnterStandalone: (key: ActivityTabKey) => void;
	onFloatingResize: (key: ActivityTabKey, delta: ActivityTabPoint) => void;
	onFloatingResizeEnd: (key: ActivityTabKey) => void;
	onFloatingTabDragEnd: (event: TabBarDragEvent<ActivityTabKey>) => boolean | undefined;
	onFloatingTabDragMove: (event: TabBarDragEvent<ActivityTabKey>) => void;
	onFloatingTabDragStart: (event: TabBarDragEvent<ActivityTabKey>) => void;
	onFloatingTabFocus: (key: ActivityTabKey) => void;
	onOverflowChange: (keys: ActivityTabKey[]) => void;
	onRemoveTab: (key: ActivityTabKey) => void;
	onReorderTabs: (keys: ActivityTabKey[]) => void;
	onResizeStart: () => void;
	onResize: (width: number) => void;
	onResizeEnd: (width: number) => void;
	/** 拖拽以进入独立模式告终：不记这次的宽度，回到分栏时还是拖之前的样子。 */
	onResizeCancel: () => void;
	/** 双击分隔条：当前标签卡回到默认宽度。 */
	onResizeReset: () => void;
	onRestoreTab: (key: string) => void;
	onTabChange: (key: ActivityTabKey) => void;
	onTabDragEnd: (event: TabBarDragEvent<ActivityTabKey>) => boolean | undefined;
	onTabDragMove: (event: TabBarDragEvent<ActivityTabKey>) => void;
	onTabDragStart: (event: TabBarDragEvent<ActivityTabKey>) => void;
}
