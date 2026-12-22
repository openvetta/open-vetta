import { ThemeSurface } from "@vetta-org/theme-ui/appearance/ThemeSurface";
import { ButtonGroup, ButtonGroupItem } from "@vetta-org/ui/button-group";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@vetta-org/ui/dropdown-menu";
import { ContextRingView } from "@vetta-org/theme-ui/chat/ContextRingView";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { useEffect, useState } from "react";
import { ConnectorGrid } from "./ConnectorGrid";
import { FadingScrollArea } from "./FadingScrollArea";
import { McpReferenceList } from "./McpReferenceList";
import { SkillList } from "./SkillList";
import { SwarmEntryRow } from "./SwarmEntryRow";
import { PANEL_REVEAL_ROWS, PANEL_REVEAL_TRANSITION } from "./constants";
import type { CommandPanelProps } from "./types";

/**
 * 命令区最大高度。
 * 它与编辑区、工具栏共处一张卡片，因此还要给短窗口留余量——纯 420 在小屏上
 * 会把整条 bar 顶到占掉大半个视口。
 */
const MAX_HEIGHT = "min(320px, 40vh)";

/** 揭幕：从上往下裁开。内容不动，因此描边、圆角与卡片接缝全程都在终态位置上。 */
const REVEAL_CLIPPED = { clipPath: "inset(100% 0 0 0)" };
const REVEAL_SHOWN = { clipPath: "inset(0% 0 0 0)" };

/** 窄输入区（容器宽度，非视口）下命令条最多平铺的动作数；超出的收进「更多」下拉。 */
const NARROW_INLINE_ACTIONS = 2;

/**
 * InputBar 的「展开」形态：命令区。
 *
 * 它是输入卡片的子节点（形态切换，不是外挂浮层），但**不参与布局**——底边钉在
 * 卡片顶沿、向上生长。否则在会话页里展开会把消息列表整体顶上去，正在读的内容
 * 会跳走。相接侧不留圆角与描边，视觉上仍是同一块面长高了。
 *
 * 区内结构：连接器宫格 + skill 列表（同一滚动容器）→ 命令条（固定在底部）。
 * 宫格随内容滚动、向下滚时让位给 skills；否则 8 个连接器就能把可滚区压到只剩几行。
 */
export function CommandPanelView({
	open,
	filter,
	items,
	activeIndex,
	operation,
	connectors,
	connectorColumns,
	actions,
	labels,
	resolveIcon,
	panelRef,
	className,
	onHoverItem,
	onSelectItem,
	onSelectConnector,
	mcp,
	swarm,
}: CommandPanelProps): JSX.Element {
	const filtering = filter.length > 0;
	const mcpRowCount = mcp?.kind === "list" ? mcp.servers.length : 0;
	// 下钻时整块内容只剩那一层，顶层的行都不出。
	const atRoot = mcp?.kind !== "server" && swarm?.kind !== "scope";
	const swarmIndexOffset = atRoot ? (operation ? 1 : 0) + mcpRowCount : 0;
	const swarmRowCount = !swarm ? 0 : swarm.kind === "entry" ? 1 : swarm.items.length;
	const skillIndexOffset = swarmIndexOffset + swarmRowCount;
	// 恰好 3 个时平铺也放得下；多于 3 个才把第 3 个起折进「更多」。
	const hasOverflow = actions.length > NARROW_INLINE_ACTIONS + 1;
	const overflowActions = hasOverflow ? actions.slice(NARROW_INLINE_ACTIONS) : [];
	const reduceMotion = useReducedMotion();
	const transition = reduceMotion ? { duration: 0 } : PANEL_REVEAL_TRANSITION;
	// 揭幕完成前列表只出可视区那几行、渐隐 mask 也先不挂：动画期间少一份重绘。
	const [revealed, setRevealed] = useState(false);
	useEffect(() => {
		if (!open) setRevealed(false);
	}, [open]);

	return (
		<AnimatePresence initial={false}>
			{open && (
				<motion.div
					key="command-region"
					ref={panelRef}
					initial={REVEAL_CLIPPED}
					animate={REVEAL_SHOWN}
					exit={REVEAL_CLIPPED}
					transition={transition}
					onAnimationComplete={() => setRevealed(true)}
					// 只在面板存在期间挂着：动画开始前就得就位才有用，收起时整块一起卸载。
					style={{ willChange: "clip-path" }}
					className={[
						// -inset-x-[--hairline]：定位父级是卡片的内容盒（已被卡片描边内缩），
						// 不外扩一个描边宽的话本区描边会比卡片描边窄一圈，接缝处看着像台阶。
						// 用 --hairline 而不是写死 1px：页面放大到非整数倍时描边会取整到整数设备像素，
						// 写死的 1px 会和它差零点几个像素，接缝处错开一格（见 shared/lib/hairline.ts）。
						// bottom 压过 100% 那 1px：底下正对着卡片的上描边（展开态置成透明，见
						// InputBarView），那 1px 不被盖住时会在接缝上留一条贯穿全宽的细线，
						// 两块面看着是被切开的。命令区自己的底边无描边，压下去正好补平。
						// 描边色由 className 传入，须与输入卡片（MessageInputSurface）的静态/聚焦色一致，
						// 否则接缝上下两截深浅不同，看起来像描边粗细不一样。
						"absolute -inset-x-[var(--hairline,1px)] bottom-[calc(100%-var(--hairline,1px))] z-10 overflow-hidden rounded-t-[20px] border border-b-0 bg-input-bar-bg transition-[border-color] duration-200",
						className,
					]
						.filter(Boolean)
						.join(" ")}
				>
					<ThemeSurface slot="chat.slashPanel" />
					<div className="relative z-10 flex flex-col" style={{ maxHeight: MAX_HEIGHT }}>
						<FadingScrollArea className="pt-2" suspended={!revealed}>
							{mcp?.kind === "server" ? (
								<McpReferenceList model={mcp} activeIndex={activeIndex} onHover={onHoverItem} />
							) : null}
							{atRoot && operation ? (
								<button
									type="button"
									data-index="0"
									disabled={operation.disabled}
									onMouseEnter={() => onHoverItem(0)}
									onClick={operation.onSelect}
									className="relative flex h-8 w-full items-center gap-2 px-4 text-left transition-colors disabled:cursor-not-allowed disabled:opacity-50"
									style={{
										background:
											activeIndex === 0 ? "color-mix(in srgb, var(--primary) 9%, transparent)" : "transparent",
									}}
								>
									{activeIndex === 0 && (
										<motion.span
											layoutId="command-panel-active-marker"
											className="absolute inset-y-1 left-0 w-0.5 rounded-full bg-primary"
											transition={{ type: "spring", stiffness: 500, damping: 32 }}
										/>
									)}
									<span className="flex h-5 w-5 shrink-0 items-center justify-center">
										{operation.contextRing ? (
											<ContextRingView {...operation.contextRing} className="pointer-events-none" />
										) : (
											<span className="h-4 w-4 rounded-full border border-border" aria-hidden="true" />
										)}
									</span>
									<span className="shrink-0 truncate text-[12.5px] font-medium text-foreground">
										{operation.label}
									</span>
									<span className="min-w-0 flex-1 truncate text-right text-[11px] text-muted-foreground/50">
										{operation.description}
									</span>
								</button>
							) : null}
							{/* 过滤态隐藏宫格：此时用户在找 skill，键盘导航也只走列表。打开 MCP 引用后由下面的列表取代宫格。 */}
							{atRoot && !filtering && !mcp && (
								<ConnectorGrid
									items={connectors}
									columns={connectorColumns}
									title={labels.connectorsSection}
									onSelect={onSelectConnector}
								/>
							)}
							{atRoot && mcp?.kind === "list" ? (
								<McpReferenceList model={mcp} activeIndex={activeIndex} onHover={onHoverItem} />
							) : null}
							{atRoot && swarm?.kind === "entry" ? (
								<div className="pt-1">
									<div className="px-4 pb-1 pt-1 text-[10px] font-medium uppercase tracking-wider text-muted-foreground/50">
										{labels.skillsSection}
									</div>
									<SwarmEntryRow
										entry={swarm.entry}
										index={swarmIndexOffset}
										active={activeIndex === swarmIndexOffset}
										onHover={onHoverItem}
									/>
								</div>
							) : null}
							{swarm?.kind === "scope" || (atRoot && swarm?.kind === "matches") ? (
								<SkillList
									items={swarm.items}
									activeIndex={activeIndex - swarmIndexOffset}
									indexOffset={swarmIndexOffset}
									labels={labels}
									filtering={filtering}
									resolveIcon={resolveIcon}
									onHover={(index) => onHoverItem(index + swarmIndexOffset)}
									onSelect={onSelectItem}
									title={swarm.title}
									disabled={swarm.unavailableReason !== undefined}
									note={swarm.unavailableReason}
									hint={swarm.kind === "scope" ? swarm.backHint : undefined}
								/>
							) : null}
							{atRoot && (items.length > 0 || (!operation && mcpRowCount === 0 && swarmRowCount === 0)) ? <SkillList
								items={items}
								activeIndex={activeIndex - skillIndexOffset}
								indexOffset={skillIndexOffset}
								labels={labels}
								filtering={filtering}
								limit={revealed ? undefined : PANEL_REVEAL_ROWS}
								resolveIcon={resolveIcon}
								onHover={(index) => onHoverItem(index + skillIndexOffset)}
								title={swarm?.kind === "matches" ? labels.skillsSection : undefined}
								onSelect={onSelectItem}
							/> : null}
						</FadingScrollArea>

						{actions.length > 0 && (
							<div className="no-scrollbar flex shrink-0 items-center overflow-x-auto px-3 pb-2 pt-1">
								<ButtonGroup blur={false} shape="square">
									{actions.map((action, index) => (
										<ButtonGroupItem
											key={action.id}
											active={action.active}
											onClick={action.onToggle}
											title={action.label}
											// 超过 3 个时，窄容器只平铺前两个，其余由「更多」承接。
											className={
												hasOverflow && index >= NARROW_INLINE_ACTIONS ? "hidden @[32rem]:inline-flex" : undefined
											}
											icon={
												action.icon ? (
													<span className="flex h-4 w-4 items-center justify-center">{action.icon}</span>
												) : undefined
											}
											label={action.label}
										/>
									))}
									{hasOverflow ? (
										<DropdownMenu>
											<DropdownMenuTrigger asChild>
												<ButtonGroupItem
													className="@[32rem]:hidden"
													active={overflowActions.some((action) => action.active)}
													title={labels.moreActions}
													aria-label={labels.moreActions}
													icon={<span className="icon-[solar--menu-dots-bold] h-4 w-4" />}
												/>
											</DropdownMenuTrigger>
											{/* keep-open：菜单挂在面板之外，否则点菜单项会被当成面板外点击而收起命令区。 */}
											<DropdownMenuContent align="end" side="top" data-command-panel-keep-open="true">
												{overflowActions.map((action) => (
													<DropdownMenuItem key={action.id} onSelect={action.onToggle}>
														{action.icon ? (
															<span className="flex h-4 w-4 shrink-0 items-center justify-center">{action.icon}</span>
														) : null}
														<span className="min-w-0 flex-1 truncate">{action.label}</span>
														{action.active ? (
															<span className="icon-[solar--check-circle-bold] h-4 w-4 shrink-0 text-primary" />
														) : null}
													</DropdownMenuItem>
												))}
											</DropdownMenuContent>
										</DropdownMenu>
									) : null}
								</ButtonGroup>
							</div>
						)}
					</div>
				</motion.div>
			)}
		</AnimatePresence>
	);
}
