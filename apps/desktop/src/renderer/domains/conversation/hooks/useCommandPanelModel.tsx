import type { SkillInfo } from "@preload/api";
import { useShortcutScope, type ShortcutBinding } from "@shared/shortcuts";
import { activeSessionAtom, contextCompactionEligibilityAtom } from "@shared/store/atoms";
import { getQueueForSession, messageQueueBySessionAtom } from "@shared/store/message-queue-atoms";
import { showToast } from "@shared/store/toast-atoms";
import { useAtomValue, useStore } from "jotai";
import { type RefObject, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import type {
	CommandPanelLabels,
	CommandPanelMcpModel,
	CommandPanelMcpServerRow,
	CommandPanelOperationItem,
	CommandPanelProps,
	CommandPanelSwarmModel,
} from "../components/command-panel/types";
import { useConnectorGrid } from "./useConnectorGrid";
import { isMcpServerDrillable, matchesMcpQuery, type McpReferenceServer } from "./mcp-references";
import { useMcpReferenceServers, useMcpTools } from "./useMcpReferences";
import {
	type InputActionBarModel,
	useInputActionBarModel,
} from "../components/useInputActionBarModel";
import { skillIconOf, useSkillIconMap } from "./useSkillIconMap";
import { useSkillList } from "./useSkillList";
import { useDefaultContextRingModel } from "./useContextRingModel";
import { SWARM_UNAVAILABLE_REASON_KEYS, useSwarmAvailability } from "./useSwarmAvailability";
import {
	type ConnectorTokenInput,
	focusInputEditor,
	removeInputTrigger,
} from "../components/input-bar/editor/inputEditorHandle";

/**
 * 面板当前显示什么：顶层（操作 + MCP 服务 + skills），或下钻到某个 MCP 服务的工具、蜂巢技能列表。
 * `query` 记下钻那一刻的过滤词，之后多打的字只用来过滤工具；蜂巢入口只在没有过滤词时出现，不用记。
 */
type CommandPanelScope =
	| { kind: "root" }
	| { kind: "mcp"; server: McpReferenceServer; query: string }
	| { kind: "swarm" };

const ROOT_SCOPE: CommandPanelScope = { kind: "root" };
const SWARM_SCOPE: CommandPanelScope = { kind: "swarm" };

/** 键盘序号上的一行：Enter 选中；能下钻的行 Tab 也下钻。 */
interface PanelEntry {
	select: () => void;
	drill?: () => void;
}

export interface CommandPanelModelInput {
	inputActions?: InputActionBarModel;
	open: boolean;
	onClose: () => void;
	onSelect: (skill: SkillInfo, icon?: string) => void;
	/** 连接器宫格与 MCP 引用共用：带 tool 时引用该服务的某个工具。 */
	onSelectConnector: (connector: ConnectorTokenInput) => void;
	/** 触发词原文（含 `/`）。 */
	filter: string;
	cwd?: string;
	className?: string;
	/** 会话级操作仅在已绑定 Runtime 的聊天输入框中可用。 */
	allowCompaction?: boolean;
}

export interface CommandPanelModel {
	viewProps: CommandPanelProps;
}

export function useCommandPanelModel({
	inputActions,
	open,
	onClose,
	onSelect,
	onSelectConnector,
	filter,
	cwd,
	className,
	allowCompaction = true,
}: CommandPanelModelInput): CommandPanelModel {
	const store = useStore();
	const { t } = useTranslation("chat");
	const normalizedFilter = filter.startsWith("/") ? filter.slice(1) : filter;
	const activeSession = useAtomValue(activeSessionAtom);
	const compactionEligibility = useAtomValue(contextCompactionEligibilityAtom);
	const queueMap = useAtomValue(messageQueueBySessionAtom);
	const contextRing = useDefaultContextRingModel(false);
	const [queueingCompaction, setQueueingCompaction] = useState(false);
	const queuedCompaction = activeSession
		? getQueueForSession(queueMap, activeSession.runtimeId).some((item) => item.kind === "context_compaction")
		: false;
	const operationMatches =
		normalizedFilter.length === 0 ||
		["compact", "compaction", "context", "压缩", "上下文"].some((term) =>
			term.includes(normalizedFilter.toLocaleLowerCase()),
		);
	// 预取：命令区第一次展开时不必再等扫盘，避免与高度动画抢主线程。
	const { items: allItems } = useSkillList({
		open,
		cwd,
		filter: normalizedFilter,
		surface: "commandPalette",
		prefetch: true,
	});
	// 蜂巢技能单独归拢（内置「蜂巢」在前），其余照原顺序。
	const { items, swarmItems } = useMemo(() => {
		const swarmItems = allItems
			.filter((skill) => skill.swarm)
			.sort((a, b) => Number(b.source === "builtin") - Number(a.source === "builtin"));
		return { items: allItems.filter((skill) => !skill.swarm), swarmItems };
	}, [allItems]);
	const swarmUnavailable = useSwarmAvailability(activeSession?.runtimeId, open && swarmItems.length > 0);
	const { items: connectors, columns } = useConnectorGrid(open, true);
	const mcpReferences = useMcpReferenceServers(open, cwd);
	const [storedScope, setScope] = useState<CommandPanelScope>(ROOT_SCOPE);
	// 删到比下钻时还短，说明用户在改顶层的过滤词，回到顶层。
	const scope =
		open && (storedScope.kind !== "mcp" || normalizedFilter.startsWith(storedScope.query)) ? storedScope : ROOT_SCOPE;
	const mcpTools = useMcpTools(scope.kind === "mcp" ? scope.server : null, cwd);
	useEffect(() => {
		if (!open) setScope(ROOT_SCOPE);
	}, [open]);
	const iconMap = useSkillIconMap(open, true);
	const resolveIcon = useCallback((skill: SkillInfo) => skillIconOf(iconMap, skill), [iconMap]);
	// 选中时把解析好的图标一起带出去：行内胶囊要和列表里显示的是同一张图。
	const selectSkill = useCallback(
		(skill: SkillInfo) => onSelect(skill, resolveIcon(skill)),
		[onSelect, resolveIcon],
	);
	const fallbackActionBar = useInputActionBarModel();
	const actionBar = inputActions ?? fallbackActionBar;
	const [activeIndex, setActiveIndex] = useState(0);
	const panelRef = useRef<HTMLDivElement>(null);
	// 仅键盘导航需要把高亮滚进视口；鼠标 hover 只改高亮，不抢滚动位置。
	const shouldScrollActiveIntoViewRef = useRef(false);

	// 过滤词一变就把高亮拉回首项，否则会指向一个已被过滤掉的位置。
	// biome-ignore lint/correctness/useExhaustiveDependencies: 依赖是「重置时机」而非读取值
	useEffect(() => {
		setActiveIndex(0);
	}, [normalizedFilter]);

	useLayoutEffect(() => {
		if (!open || !shouldScrollActiveIntoViewRef.current) return;
		shouldScrollActiveIntoViewRef.current = false;
		panelRef.current?.querySelector(`[data-index="${activeIndex}"]`)?.scrollIntoView({ block: "nearest" });
	}, [activeIndex, open]);

	const selectCompaction = useCallback(() => {
		if (!activeSession || queueingCompaction || queuedCompaction || contextRing?.isCompacting) return;
		setQueueingCompaction(true);
		removeInputTrigger(store);
		onClose();
		focusInputEditor(store);
		void window.vetta.session.queueContextCompaction(activeSession.runtimeId).catch((error) => {
			console.warn("[useCommandPanelModel] queue context compaction failed", error);
			showToast({
				variant: "error",
				title: t("slashPanel.compaction.errorTitle"),
				message: error instanceof Error ? error.message : t("slashPanel.compaction.errorMessage"),
			});
		}).finally(() => setQueueingCompaction(false));
	}, [activeSession, contextRing?.isCompacting, onClose, queuedCompaction, queueingCompaction, t]);

	const operation = useMemo<CommandPanelOperationItem | undefined>(() => {
		if (!allowCompaction || !activeSession || !operationMatches || compactionEligibility.status === "ineligible") return undefined;
		const percent = contextRing ? Math.round(Math.min(100, Math.max(0, contextRing.percent))) : null;
		const description = contextRing?.isCompacting
			? t("slashPanel.compaction.compacting")
			: queuedCompaction || queueingCompaction
				? t("slashPanel.compaction.queued")
				: percent === null
					? t("slashPanel.compaction.descriptionUnknown")
					: t("slashPanel.compaction.description", { percent });
		return {
			id: "__builtin_context_compaction__",
			label: t("slashPanel.compaction.label"),
			description,
			contextRing: contextRing
				? {
						percent: contextRing.percent,
						offset: contextRing.offset,
						color: contextRing.color,
						isCompacting: contextRing.isCompacting,
						tooltip: contextRing.tooltip,
					}
				: null,
			disabled: queuedCompaction || queueingCompaction || Boolean(contextRing?.isCompacting),
			onSelect: selectCompaction,
		};
	}, [activeSession, allowCompaction, compactionEligibility.status, contextRing, operationMatches, queuedCompaction, queueingCompaction, selectCompaction, t]);

	const citeMcp = useCallback(
		(server: McpReferenceServer, tool?: string) =>
			onSelectConnector({
				name: server.name,
				label: server.label,
				...(server.iconUrl ? { iconUrl: server.iconUrl } : {}),
				...(tool ? { tool } : {}),
			}),
		[onSelectConnector],
	);
	const enterScope = useCallback((next: CommandPanelScope) => {
		setScope(next);
		setActiveIndex(0);
	}, []);

	const mcpServerRow = useCallback(
		(server: McpReferenceServer, drillable: boolean): CommandPanelMcpServerRow => ({
			id: server.name,
			label: server.label,
			...(server.iconUrl ? { iconUrl: server.iconUrl } : {}),
			...(server.origin === "project" ? { tag: t("slashPanel.mcp.projectTag") } : {}),
			drillable,
			onSelect: drillable
				? () => enterScope({ kind: "mcp", server, query: normalizedFilter })
				: () => citeMcp(server),
		}),
		[citeMcp, enterScope, normalizedFilter, t],
	);

	const swarm = useMemo((): CommandPanelSwarmModel | undefined => {
		const group = {
			title: t("slashPanel.swarm.title"),
			items: swarmItems,
			...(swarmUnavailable ? { unavailableReason: t(SWARM_UNAVAILABLE_REASON_KEYS[swarmUnavailable]) } : {}),
		};
		if (scope.kind === "swarm") return { kind: "scope", backHint: t("slashPanel.swarm.backHint"), ...group };
		const [first] = swarmItems;
		if (!first) return undefined;
		if (normalizedFilter.length > 0) return { kind: "matches", ...group };
		// 只有一个（通常是内置「蜂巢」）就直接选它，不多套一层。
		const drillable = swarmItems.length > 1;
		const icon = resolveIcon(first);
		return {
			kind: "entry",
			entry: {
				label: group.title,
				description:
					group.unavailableReason ??
					(drillable ? t("slashPanel.swarm.entryCount", { count: swarmItems.length }) : first.description),
				...(icon ? { icon } : {}),
				drillable,
				disabled: swarmUnavailable !== null,
				onSelect: drillable ? () => enterScope(SWARM_SCOPE) : () => selectSkill(first),
			},
		};
	}, [enterScope, normalizedFilter, resolveIcon, scope.kind, selectSkill, swarmItems, swarmUnavailable, t]);

	const swarmRowCount = !swarm ? 0 : swarm.kind === "entry" ? 1 : swarm.items.length;
	const mcp = useMemo((): CommandPanelMcpModel | undefined => {
		if (!mcpReferences.enabled) return undefined;
		if (scope.kind === "mcp") {
			const toolQuery = normalizedFilter.slice(scope.query.length);
			return {
				kind: "server",
				server: mcpServerRow(scope.server, false),
				serverHint: t("slashPanel.mcp.citeServer"),
				backHint: t("slashPanel.mcp.backHint"),
				tools:
					mcpTools.status === "ready"
						? {
								status: "ready",
								rows: mcpTools.tools
									.filter((tool) => matchesMcpQuery(toolQuery, tool.name))
									.map((tool) => ({
										id: tool.name,
										label: tool.name,
										...(tool.description ? { description: tool.description } : {}),
										onSelect: () => citeMcp(scope.server, tool.name),
									})),
								emptyMessage: toolQuery ? t("slashPanel.emptyNoMatch") : t("slashPanel.mcp.noTools"),
							}
						: mcpTools.status === "error"
							? { status: "error", message: t("slashPanel.mcp.loadFailed", { message: mcpTools.message }) }
							: { status: "loading", message: t("slashPanel.mcp.loading") },
			};
		}
		return {
			kind: "list",
			title: t("slashPanel.mcp.section"),
			indexOffset: (operation ? 1 : 0) + swarmRowCount,
			servers: mcpReferences.servers
				.filter((server) => matchesMcpQuery(normalizedFilter, server.label, server.name))
				.map((server) => mcpServerRow(server, isMcpServerDrillable(server, cwd))),
		};
	}, [citeMcp, cwd, mcpReferences, mcpServerRow, mcpTools, normalizedFilter, operation, scope, swarmRowCount, t]);

	const entries = useMemo((): PanelEntry[] => {
		if (mcp?.kind === "server") {
			return [
				{ select: mcp.server.onSelect },
				...(mcp.tools.status === "ready" ? mcp.tools.rows.map((row) => ({ select: row.onSelect })) : []),
			];
		}
		// 置灰的蜂巢行仍占键盘序号（高亮能停上去看原因），只是选不中。
		const swarmEntries: PanelEntry[] = !swarm
			? []
			: swarm.kind === "entry"
				? [
						swarm.entry.disabled
							? { select: () => undefined }
							: {
									select: swarm.entry.onSelect,
									...(swarm.entry.drillable ? { drill: swarm.entry.onSelect } : {}),
								},
					]
				: swarm.items.map((skill) => ({
						select: swarm.unavailableReason ? () => undefined : () => selectSkill(skill),
					}));
		if (swarm?.kind === "scope") return swarmEntries;
		return [
			...(operation ? [{ select: operation.onSelect }] : []),
			...swarmEntries,
			...(mcp?.kind === "list"
				? mcp.servers.map((row) => ({ select: row.onSelect, ...(row.drillable ? { drill: row.onSelect } : {}) }))
				: []),
			...items.map((skill) => ({ select: () => selectSkill(skill) })),
		];
	}, [items, mcp, operation, selectSkill, swarm]);

	const selectItem = useCallback(
		(skill: SkillInfo) => {
			if (skill.swarm && swarmUnavailable) return;
			selectSkill(skill);
		},
		[selectSkill, swarmUnavailable],
	);

	const keyBindings = useMemo((): ShortcutBinding[] => {
		const itemCount = entries.length;
		const drill = entries[activeIndex]?.drill;
		return [
			{
				key: "arrowdown",
				run: () => {
					if (itemCount === 0) return;
					shouldScrollActiveIntoViewRef.current = true;
					setActiveIndex((index) => (index + 1) % itemCount);
				},
			},
			{
				key: "arrowup",
				run: () => {
					if (itemCount === 0) return;
					shouldScrollActiveIntoViewRef.current = true;
					setActiveIndex((index) => (index - 1 + itemCount) % itemCount);
				},
			},
			{
				key: "enter",
				run: () => entries[activeIndex]?.select(),
			},
			{
				key: "escape",
				// 下钻里 Esc 是返回上一层，不是收起面板。
				run: () => (scope.kind === "root" ? onClose() : enterScope(ROOT_SCOPE)),
			},
			// 只在当前行能下钻时接管 Tab，否则 Tab 仍归输入框（填入输入预测等）。
			...(drill ? [{ key: "tab", run: drill }] : []),
		];
	}, [activeIndex, enterScope, entries, onClose, scope.kind]);

	useShortcutScope({
		id: "overlay:command-panel",
		kind: "overlay",
		active: open,
		exclusive: false,
		bindings: keyBindings,
	});

	useEffect(() => {
		if (!open) return;
		function handleClick(event: MouseEvent): void {
			const target = event.target as Node;
			if (!panelRef.current || panelRef.current.contains(target)) return;
			// 「+」按钮自己负责开合，别让这里先把它关掉（否则它永远只能开、不能收）。
			// keep-open 是展开态才出现的「插图 / 附件」：mousedown 就收面板会把按钮连带卸载，
			// 后续的 click 落不到元素上，文件选择器根本弹不出来。
			if (
				target instanceof Element &&
				target.closest("[data-command-panel-toggle],[data-command-panel-keep-open]")
			) {
				return;
			}
			onClose();
		}
		// 延后一帧再挂：打开面板的那次 mousedown 否则会立刻把它关掉。
		const timer = setTimeout(() => document.addEventListener("mousedown", handleClick), 0);
		return () => {
			clearTimeout(timer);
			document.removeEventListener("mousedown", handleClick);
		};
	}, [onClose, open]);

	const labels: CommandPanelLabels = useMemo(
		() => ({
			header: t("slashPanel.header"),
			resultCount: t("slashPanel.resultCount", { count: allItems.length }),
			connectorsSection: t("slashPanel.connectorsSection"),
			skillsSection: t("slashPanel.skillsSection"),
			moreActions: t("slashPanel.moreActions"),
			emptyNoMatch: t("slashPanel.emptyNoMatch"),
			emptyNoMatchHint: t("slashPanel.emptyNoMatchHint"),
			emptyNoSkills: t("slashPanel.emptyNoSkills"),
			emptyNoSkillsHint: t("slashPanel.emptyNoSkillsHint"),
		}),
		[allItems.length, t],
	);

	const actions = useMemo(
		() => [
			...actionBar.builtins.map((builtin) => ({
				id: builtin.id,
				label: builtin.label,
				icon: <span className={`${builtin.iconClass} flex h-3.5 w-3.5 items-center justify-center`} />,
				active: builtin.active,
				onToggle: builtin.onToggle,
			})),
			...actionBar.items.map((item) => ({
				id: item.id,
				label: item.label,
				icon: item.icon,
				active: item.active,
				onToggle: () => actionBar.actions.toggleItem(item.id),
			})),
		],
		[actionBar],
	);

	return {
		viewProps: {
			open,
			filter: normalizedFilter,
			items,
			activeIndex,
			operation,
			connectors,
			connectorColumns: columns,
			actions,
			labels,
			resolveIcon,
			panelRef: panelRef as RefObject<HTMLDivElement | null>,
			className,
			onHoverItem: setActiveIndex,
			onSelectItem: selectItem,
			onSelectConnector,
			...(mcp ? { mcp } : {}),
			...(swarm ? { swarm } : {}),
		},
	};
}
