import { ButtonGroup, ButtonGroupItem } from "@vetta-org/ui/button-group";
import { glassButtonSurfaceClass } from "@vetta-org/ui/glass-button";
import { Popover, PopoverContent, PopoverTrigger } from "@vetta-org/ui/popover";
import { cn } from "@vetta-org/ui/utils";
import { type JSX, type ReactNode, type RefObject, useLayoutEffect, useRef, useState } from "react";
import { useHeaderCrowded } from "../app-shell/header-crowding";
import { DEFAULT_PLUGIN_TAB_ICON, type HiddenTabEntryView } from "./PluginTabPickerView";
import { tabShift, useTabStripReorder, useTabStripScroll } from "./use-tab-strip";

export interface StandaloneTabItem {
	readonly key: string;
	readonly label: string;
	readonly icon?: ReactNode;
	readonly badge?: number;
}

export interface StandaloneTabsViewProps {
	/** 会话全名：标签上只写「对话」，全名放在悬停提示里。 */
	readonly sessionTitle: string;
	/** 第一个标签里「对话」前面的「项目 / 分支 /」。 */
	readonly sessionCrumb?: ReactNode;
	/** 会话不在前台时也要看得见的状态：正在运行，或停下来等用户处理。 */
	readonly sessionStatus: "idle" | "running" | "waiting";
	readonly tabs: readonly StandaloneTabItem[];
	/** 前台标签；null 表示会话。 */
	readonly active: string | null;
	/** 「+」菜单里还能添加的标签卡。 */
	readonly addable: readonly HiddenTabEntryView[];
	readonly onSelect: (key: string | null) => void;
	readonly onClose: (key: string) => void;
	readonly onAdd: (key: string) => void;
	/** 拖拽松手后的新顺序，不含会话标签（它固定在最前）。 */
	readonly onReorder: (keys: string[]) => void;
	readonly labels: {
		readonly tabList: string;
		readonly session: string;
		readonly add: string;
		readonly close: string;
		readonly running: string;
		readonly waiting: string;
	};
}

function TabIcon({ icon }: { readonly icon: ReactNode }): JSX.Element {
	if (typeof icon === "string") return <span aria-hidden className={cn(icon, "h-3.5 w-3.5 shrink-0")} />;
	return (
		<span
			aria-hidden
			className="flex h-3.5 w-3.5 shrink-0 items-center justify-center [&>svg]:h-full [&>svg]:w-full"
		>
			{icon}
		</span>
	);
}

/**
 * 标签是幽灵态的 ButtonGroup：没有容器底，当前标签是一颗 GlassButton 的样子，其余悬停才有底色，相邻标签之间一条细竖线。
 * 当前标签两侧不画线，底色已经把它和邻居分开。用 ::after 是因为幽灵态会关掉子项的 ::before。
 * 一格里有「切换」和「关闭」两个按钮，ButtonGroupItem 只能是单个按钮，所以格子自己画同一套状态。
 */
const TAB_SHELL_CLASS = "group/tab relative flex shrink-0 rounded-full transition-colors";

/** 标签底：当前标签用 GlassButton 的材质（顶栏底是纯色，不需要模糊；标签条会裁剪，不要外投影），其余平时没有底。 */
function tabSurface(active: boolean): {
	readonly className: string;
	readonly "data-active"?: true;
	readonly "data-slot"?: string;
	readonly "data-variant"?: string;
} {
	if (!active) return { className: "hover:bg-foreground/[0.07]" };
	return {
		className: glassButtonSurfaceClass({ blur: false, elevated: false }),
		"data-active": true,
		"data-slot": "glass-button",
		"data-variant": "glass",
	};
}

const TAB_DIVIDER_CLASS =
	"after:pointer-events-none after:absolute after:top-1/2 after:-left-[4.5px] after:h-3.5 after:w-px after:-translate-y-1/2 after:bg-foreground/15";
/** 拖起来的标签浮在别的标签上面，底色必须不透明。投影要小：标签条上下只留 8px，大投影会被裁出直角。 */
const TAB_DRAGGING_CLASS =
	"z-10 cursor-grabbing bg-[color-mix(in_srgb,var(--foreground)_14%,var(--background))] shadow-sm transition-none";

/** 32px：与旁边玻璃按钮组的外框等高（28px 按钮加上下各 2px 内边距）；幽灵组的内边距看不见，一律去掉。 */
const TAB_BUTTON_CLASS =
	"flex h-8 min-w-0 flex-1 items-center gap-1.5 rounded-full pl-3 text-[13px] font-medium text-muted-foreground outline-none transition-colors hover:text-foreground focus-visible:ring-1 focus-visible:ring-ring aria-selected:text-foreground";

/**
 * 放不下时在右缘渐隐，不加省略号。渐隐区是文字后的 0.75rem 留白，用负边距借按钮的右内边距，不撑宽标签。
 * 未选中的标签不给关闭按钮留位置，悬停时按钮盖在文字末尾，那一段文字一并淡掉。
 */
function TabLabel({ children }: { readonly children: string }): JSX.Element {
	return (
		<span
			className={cn(
				"-mr-3 min-w-0 flex-1 overflow-hidden whitespace-nowrap text-left",
				"[mask-image:linear-gradient(to_right,#000_calc(100%-0.75rem),transparent)]",
				"group-[:hover:not([data-active])]/tab:[mask-image:linear-gradient(to_right,#000_calc(100%-2.5rem),transparent_calc(100%-1.5rem))]",
			)}
		>
			<span className="pr-3">{children}</span>
		</span>
	);
}

function AddTabMenu({
	label,
	entries,
	onAdd,
}: {
	readonly label: string;
	readonly entries: readonly HiddenTabEntryView[];
	readonly onAdd: (key: string) => void;
}): JSX.Element {
	const [open, setOpen] = useState(false);
	return (
		<Popover open={open} onOpenChange={setOpen}>
			<PopoverTrigger asChild>
				<ButtonGroupItem
					title={label}
					aria-label={label}
					className="h-8"
					icon={<span aria-hidden className="icon-[mdi--plus] h-4 w-4" />}
				/>
			</PopoverTrigger>
			<PopoverContent align="start" sideOffset={6} className="max-h-80 w-56 gap-0 overflow-y-auto p-1.5">
				{entries.map((entry) => (
					<button
						key={entry.key}
						type="button"
						onClick={() => {
							setOpen(false);
							onAdd(entry.key);
						}}
						className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-muted-foreground hover:bg-muted"
					>
						<TabIcon icon={entry.icon ?? DEFAULT_PLUGIN_TAB_ICON} />
						<span className="min-w-0 flex-1 truncate text-[13px] text-foreground">{entry.label}</span>
						{entry.subtitle && entry.subtitle !== entry.label ? (
							<span className="max-w-[45%] shrink-0 truncate text-[11px]">{entry.subtitle}</span>
						) : null}
					</button>
				))}
			</PopoverContent>
		</Popover>
	);
}

/**
 * 把「全部标签完整显示要多宽」写到根元素上，顶栏据此提前收起右侧按钮（见 header-crowding）。
 * 标签条会滚动、项目名会收起，看实际占用的宽度永远都「放得下」。
 */
function useHeaderDemand({
	rootRef,
	sessionRef,
	crumbRef,
	stripRef,
}: Record<"rootRef" | "sessionRef" | "crumbRef" | "stripRef", RefObject<HTMLDivElement | null>>): void {
	const measure = (): void => {
		const root = rootRef.current;
		const session = sessionRef.current;
		const crumb = crumbRef.current;
		const strip = stripRef.current;
		if (!root || !session || !crumb || !strip) return;
		// 项目名收起时脱离文档流但仍能量到宽度。
		const hiddenCrumb = crumb.dataset.compact ? crumb.offsetWidth : 0;
		const hiddenTabs = strip.scrollWidth - strip.clientWidth;
		const visible = Array.from(root.children).reduce((sum, child) => sum + (child as HTMLElement).offsetWidth, 0);
		root.dataset.headerDemand = String(visible + hiddenCrumb + hiddenTabs);
	};
	// 每次渲染后都量：标签增减、改名、收起项目名都会改变它。
	useLayoutEffect(measure);
	// biome-ignore lint/correctness/useExhaustiveDependencies: 只读 ref，挂载时订阅一次
	useLayoutEffect(() => {
		if (typeof ResizeObserver === "undefined") return;
		const observer = new ResizeObserver(measure);
		for (const ref of [sessionRef, crumbRef, stripRef]) if (ref.current) observer.observe(ref.current);
		return () => observer.disconnect();
	}, []);
}

/** 独立模式的顶栏标签：第一个是会话（固定，不能关闭、不参与滚动和排序），后面是活动面板的标签卡，末尾是添加。 */
export function StandaloneTabsView({
	sessionTitle,
	sessionCrumb,
	sessionStatus,
	tabs,
	active,
	addable,
	onSelect,
	onClose,
	onAdd,
	onReorder,
	labels,
}: StandaloneTabsViewProps): JSX.Element {
	const { stripRef, overflow, onScroll, onWheel } = useTabStripScroll(active, tabs.length);
	const reorder = useTabStripReorder({ keys: tabs.map((tab) => tab.key), stripRef, onReorder });
	const { drag } = reorder;
	// 空间一紧张右侧先收进「更多」；收完还放不下，第一个标签只留「对话」，再不够就横向滚动。
	const crowded = useHeaderCrowded();
	const rootRef = useRef<HTMLDivElement>(null);
	const sessionRef = useRef<HTMLDivElement>(null);
	const crumbRef = useRef<HTMLDivElement>(null);
	useHeaderDemand({ rootRef, sessionRef, crumbRef, stripRef });
	const statusLabel =
		sessionStatus === "waiting" ? labels.waiting : sessionStatus === "running" ? labels.running : undefined;
	return (
		<div ref={rootRef} className="group/standalone-tabs no-drag flex min-w-0 items-center gap-1">
			<ButtonGroup variant="ghost" role="tablist" aria-label={labels.tabList} className="min-w-0 p-0">
				<div
					ref={sessionRef}
					{...tabSurface(active === null)}
					className={cn(TAB_SHELL_CLASS, tabSurface(active === null).className)}
				>
					{/* 按钮的点击范围铺满整格，点项目名也是切回对话；分支徽标自己开回点击，菜单照常可用。 */}
					<div
						ref={crumbRef}
						data-compact={crowded || undefined}
						className={cn("pointer-events-none flex pl-3 empty:hidden", crowded && "invisible absolute w-max")}
					>
						{sessionCrumb}
					</div>
					<button
						type="button"
						role="tab"
						aria-selected={active === null}
						title={sessionTitle}
						onClick={() => onSelect(null)}
						className={cn(
							TAB_BUTTON_CLASS,
							"flex-none pr-3 after:absolute after:inset-0 after:rounded-full",
							!crowded && "[:not(:empty)+&]:pl-2",
						)}
					>
						{statusLabel ? (
							<span
								role="img"
								aria-label={statusLabel}
								title={statusLabel}
								className={cn(
									"h-1.5 w-1.5 shrink-0 rounded-full",
									sessionStatus === "waiting" ? "bg-amber-400" : "vetta-live-dot bg-primary",
								)}
							/>
						) : null}
						<span className="whitespace-nowrap">{labels.session}</span>
					</button>
				</div>
				<div
					ref={stripRef}
					onScroll={onScroll}
					onWheel={onWheel}
					className={cn(
						// 上下多留 8px 再用负边距收回：拖起来的标签有阴影，不能被滚动容器裁掉。
						"no-scrollbar -my-2 flex min-w-0 items-center gap-2 overflow-x-auto overflow-y-hidden overscroll-x-contain py-2",
						tabs.length > 0 && "pl-2",
						// 还能往那边滚时，那一端渐隐。
						overflow.start &&
							overflow.end &&
							"[mask-image:linear-gradient(to_right,transparent,#000_1.25rem,#000_calc(100%-1.25rem),transparent)]",
						overflow.start && !overflow.end && "[mask-image:linear-gradient(to_right,transparent,#000_1.25rem)]",
						!overflow.start &&
							overflow.end &&
							"[mask-image:linear-gradient(to_right,#000_calc(100%-1.25rem),transparent)]",
					)}
				>
					{tabs.map((tab, index) => (
						<div
							key={tab.key}
							data-tabkey={tab.key}
							{...tabSurface(active === tab.key)}
							className={cn(
								TAB_SHELL_CLASS,
								// 拖起来的底要不透明，不叠玻璃的半透明底。
								drag?.key !== tab.key && tabSurface(active === tab.key).className,
								"max-w-[180px]",
								// 前一格是会话标签或上一张；拖动时格子在错位，竖线全部收起。
								!drag && active !== tab.key && active !== (tabs[index - 1]?.key ?? null) && TAB_DIVIDER_CLASS,
								drag &&
									(drag.key === tab.key
										? TAB_DRAGGING_CLASS
										: "transition-transform duration-150 ease-out motion-reduce:transition-none"),
							)}
							// 被拖那格的位移由 useTabStripReorder 直接写到元素上，这里不能给值，否则重渲会盖掉。
							style={drag && drag.key !== tab.key ? { transform: `translateX(${tabShift(drag, index)}px)` } : undefined}
						>
							<button
								type="button"
								role="tab"
								aria-selected={active === tab.key}
								title={tab.label}
								onPointerDown={(event) => reorder.onPointerDown(event, tab.key)}
								onClick={() => {
									if (!reorder.isClickSuppressed()) onSelect(tab.key);
								}}
								onAuxClick={(event) => {
									if (event.button === 1) onClose(tab.key);
								}}
								className={cn(TAB_BUTTON_CLASS, "pr-3 group-data-[active]/tab:pr-7")}
							>
								{tab.icon != null ? <TabIcon icon={tab.icon} /> : null}
								<TabLabel>{tab.label}</TabLabel>
								{tab.badge && tab.badge > 0 ? (
									<span className="shrink-0 text-[10px] font-semibold tabular-nums text-primary group-[:hover:not([data-active])]/tab:invisible">
										{tab.badge > 99 ? "99+" : tab.badge}
									</span>
								) : null}
							</button>
							<button
								type="button"
								title={labels.close}
								aria-label={`${labels.close}: ${tab.label}`}
								onClick={() => onClose(tab.key)}
								className="absolute right-1 top-1/2 flex h-5 w-5 -translate-y-1/2 items-center justify-center rounded-full text-muted-foreground opacity-0 outline-none transition-[opacity,color,background-color] hover:bg-foreground/10 hover:text-foreground focus-visible:opacity-100 focus-visible:ring-1 focus-visible:ring-ring group-hover/tab:opacity-100 group-data-[active]/tab:opacity-100"
							>
								<span aria-hidden className="icon-[mdi--close] h-3.5 w-3.5" />
							</button>
						</div>
					))}
				</div>
			</ButtonGroup>
			{/* 悬浮标签栏、键盘聚焦或菜单打开时才出现；始终占位，出现时标签不挪动。 */}
			{addable.length > 0 ? (
				<ButtonGroup
					variant="ghost"
					className="shrink-0 p-0 opacity-0 transition-opacity focus-within:opacity-100 group-hover/standalone-tabs:opacity-100 has-[[data-state=open]]:opacity-100"
				>
					<AddTabMenu label={labels.add} entries={addable} onAdd={onAdd} />
				</ButtonGroup>
			) : null}
		</div>
	);
}
