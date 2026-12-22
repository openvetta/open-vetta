import type { SkillInfo } from "@preload/api";
import type { ContextRingViewProps } from "@vetta-org/theme-ui/chat";
import type { ConnectorGridItem } from "../../hooks/useConnectorGrid";
import type { ConnectorTokenInput } from "../input-bar/editor/inputEditorHandle";

export interface SkillListLabels {
	/** source → 展示用的小标签（内置 / 插件 / 场景 …）；不传则不渲染这枚 badge。 */
	sourceLabel?: (source: string) => string;
	emptyNoMatch: string;
	/** 空态卡片里的第二行提示（有过滤词但没命中）。 */
	emptyNoMatchHint: string;
	emptyNoSkills: string;
	/** 空态卡片里的第二行提示（本来就没有可用条目）。 */
	emptyNoSkillsHint: string;
}

export interface SkillListProps {
	items: readonly SkillInfo[];
	activeIndex: number;
	indexOffset?: number;
	labels: SkillListLabels;
	filtering: boolean;
	/**
	 * 本次只渲染前 N 行。展开动画期间用它把「一次性布局上百行」推到动画之后，
	 * 不传则全量渲染。
	 */
	limit?: number;
	/** 市场目录里的图标（`solar:xxx` 或图片 URL）；返回 undefined 时落默认图。 */
	resolveIcon?: (skill: SkillInfo) => string | undefined;
	onHover: (index: number) => void;
	onSelect: (skill: SkillInfo) => void;
	/** 分组标题；不传则不渲染。 */
	title?: string;
	/** 置灰：行仍可悬停看说明，但选不中；note 写在标题旁说明原因。 */
	disabled?: boolean;
	note?: string;
	/** 标题行右侧的提示（如「Esc 返回」）。 */
	hint?: string;
}

/** 顶层的蜂巢行；`drillable` 时行尾带箭头，选中是进入蜂巢技能列表，否则直接选中唯一的那个技能。 */
export interface CommandPanelSwarmEntry {
	label: string;
	/** 行右侧说明；当前会话不能开蜂群时是原因。 */
	description: string;
	icon?: string;
	drillable: boolean;
	disabled: boolean;
	onSelect: () => void;
}

/**
 * 斜杠面板里的蜂巢技能（docs/swarm/swarm-skills.md），排在最上面，只在压缩操作之后。
 * - entry：没有过滤词时只占一行；
 * - matches：有过滤词时直接列出命中的蜂巢技能，不必先进二级；
 * - scope：下钻后整块内容换成蜂巢技能列表，序号从 0 起。
 * 当前会话不能开蜂群时整组置灰，unavailableReason 说明原因。
 */
export type CommandPanelSwarmModel =
	| { kind: "entry"; entry: CommandPanelSwarmEntry }
	| { kind: "matches"; title: string; items: readonly SkillInfo[]; unavailableReason?: string }
	| { kind: "scope"; title: string; backHint: string; items: readonly SkillInfo[]; unavailableReason?: string };

export interface CommandPanelLabels extends SkillListLabels {
	header: string;
	resultCount: string;
	connectorsSection: string;
	/** 技能的分组标题；只在有蜂巢技能时显示。 */
	skillsSection?: string;
	/** 窄屏下收纳多余动作的下拉按钮名称。 */
	moreActions: string;
}

export interface CommandPanelActionItem {
	id: string;
	label: string;
	icon?: React.ReactNode;
	active: boolean;
	onToggle: () => void;
}

export interface CommandPanelOperationItem {
	id: string;
	label: string;
	description: string;
	contextRing: Omit<ContextRingViewProps, "className"> | null;
	disabled: boolean;
	onSelect: () => void;
}

/** MCP 服务行；`drillable` 时行尾带箭头，选中是进入工具列表，否则直接引用整个服务。 */
export interface CommandPanelMcpServerRow {
	id: string;
	label: string;
	iconUrl?: string;
	/** 来源小标签（如「项目」）；全局与内置不显示。 */
	tag?: string;
	drillable: boolean;
	onSelect: () => void;
}

export interface CommandPanelMcpToolRow {
	id: string;
	label: string;
	description?: string;
	onSelect: () => void;
}

/**
 * 斜杠面板里的 MCP 部分。没有它就是原来的面板（连接器宫格 + skills）。
 * - list：服务行排在 skills 前，键盘序号接在压缩操作与蜂巢行之后；
 * - server：下钻到一个服务，整块内容换成「服务本身 + 工具」，序号从 0 起。
 */
export type CommandPanelMcpModel =
	| {
			kind: "list";
			title: string;
			servers: readonly CommandPanelMcpServerRow[];
			/** 第一行服务的键盘序号。 */
			indexOffset: number;
	  }
	| {
			kind: "server";
			server: CommandPanelMcpServerRow;
			/** 第一行：引用整个服务时的说明文字。 */
			serverHint: string;
			backHint: string;
			tools:
				| { status: "loading"; message: string }
				| { status: "error"; message: string }
				| { status: "ready"; rows: readonly CommandPanelMcpToolRow[]; emptyMessage: string };
	  };

export interface CommandPanelProps {
	/** 展开 / 收缩：命令区是 InputBar 的一种形态，不是浮层。 */
	open: boolean;
	/** 归一化后的过滤词（不含 `/`）。 */
	filter: string;
	items: readonly SkillInfo[];
	activeIndex: number;
	operation?: CommandPanelOperationItem;
	connectors: readonly ConnectorGridItem[];
	connectorColumns: number;
	actions: readonly CommandPanelActionItem[];
	labels: CommandPanelLabels;
	resolveIcon: (skill: SkillInfo) => string | undefined;
	panelRef: React.RefObject<HTMLDivElement | null>;
	className?: string;
	onHoverItem: (index: number) => void;
	onSelectItem: (skill: SkillInfo) => void;
	onSelectConnector: (connector: ConnectorTokenInput) => void;
	/** 设置里打开「在输入框中引用 MCP」后才有；有它时不显示连接器宫格。 */
	mcp?: CommandPanelMcpModel;
	/** 有蜂巢技能（且命中过滤词）时才有；下钻到蜂巢技能列表时始终有。 */
	swarm?: CommandPanelSwarmModel;
}
