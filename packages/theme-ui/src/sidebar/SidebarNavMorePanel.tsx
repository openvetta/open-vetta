import { DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator } from "@vetta-org/ui/dropdown-menu";
import { type JSX, type KeyboardEvent, type RefCallback, useLayoutEffect, useRef } from "react";
import type { SidebarNavItem } from "@vetta-org/theme-sdk/sidebar";
import { cn } from "@vetta-org/ui/utils";
import { MenuDragHandle, MenuDropLine } from "../shared/SortableMenuItems";
import { SidebarNavBadgeView } from "./SidebarNavBadgeView";
import type { SidebarNavDragHandlers, SidebarNavRegion } from "./useSidebarNavDrag";
import { SidebarNavIcon } from "./SidebarNavIcon";

export interface SidebarNavMorePanelLabels {
	/** 置顶区分组标题。 */
	pinnedTitle: string;
	/** 收纳区分组标题。 */
	moreTitle: string;
	pin: string;
	unpin: string;
	/** 置顶区已满时 pin 按钮的 title。 */
	pinFull: string;
	reset: string;
	/** 悬停拖动把手时的提示，说明可以拖动或用键盘调整顺序。 */
	reorderHint?: string;
}

export interface SidebarNavMorePanelProps {
	canPinMore: boolean;
	drag: SidebarNavDragHandlers & { draggingKey: string | null };
	labels: SidebarNavMorePanelLabels;
	moreItems: readonly SidebarNavItem[];
	onItemClick: (item: SidebarNavItem) => void;
	onItemIntent?: (item: SidebarNavItem) => void;
	/** 把 `key` 放进 `region`，落在 `beforeKey` 之前；null 表示末尾。键盘排序用。 */
	onMove: (key: string, region: SidebarNavRegion, beforeKey: string | null) => void;
	onPin: (key: string) => void;
	onReset: () => void;
	onUnpin: (key: string) => void;
	pinnedItems: readonly SidebarNavItem[];
}

// 行内不加任何 transition：菜单里 20+ 行，每行的 hover 过渡（尤其 pin 按钮的 opacity）
// 会在指针划过时反复创建合成层动画，实测 hover 帧间隔从 14ms 劣化到 p95 70ms。
function NavRow({
	drag,
	dropAfter,
	dropBefore,
	item,
	itemRef,
	labels,
	onKeyDown,
	onIntent,
	onSelect,
	onTogglePin,
	pinDisabled,
	region,
}: {
	drag: SidebarNavMorePanelProps["drag"];
	dropAfter: boolean;
	dropBefore: boolean;
	item: SidebarNavItem;
	itemRef: RefCallback<HTMLDivElement>;
	labels: SidebarNavMorePanelLabels;
	onKeyDown: (event: KeyboardEvent<HTMLElement>) => void;
	onIntent?: () => void;
	onSelect: () => void;
	onTogglePin: () => void;
	pinDisabled: boolean;
	region: SidebarNavRegion;
}): JSX.Element {
	const { draggable, ...dragHandlers } = drag.itemProps(item, region);
	const pinned = region === "pinned";
	return (
		<DropdownMenuItem
			ref={itemRef}
			aria-keyshortcuts={draggable ? "Alt+ArrowUp Alt+ArrowDown" : undefined}
			className={cn(
				"group/nav-row pr-1",
				item.active && "bg-foreground/[0.06] font-medium",
				drag.draggingKey === item.key && "opacity-40",
			)}
			draggable={draggable}
			{...dragHandlers}
			// 指针划过时 Radix 会把焦点移到该项，所以 onFocus 同时覆盖悬停与键盘。
			onFocus={onIntent}
			onKeyDown={onKeyDown}
			onSelect={onSelect}
		>
			{dropBefore ? <MenuDropLine className="-top-px" /> : null}
			{dropAfter ? <MenuDropLine className="-bottom-px" /> : null}
			<span className="flex shrink-0" title={draggable ? labels.reorderHint : undefined}>
				<MenuDragHandle className={draggable ? undefined : "invisible"} />
			</span>
			<SidebarNavIcon icon={item.icon} iconUrl={item.iconUrl} />
			<span className="min-w-0 flex-1 truncate" title={item.title ?? item.label}>
				{item.label}
			</span>
			{item.badge && <SidebarNavBadgeView badge={item.badge} />}
			{item.locked === true ? null : (
				<button
					type="button"
					// 键盘用 Alt+↑ / Alt+↓ 跨区移动，这里只服务指针，不进焦点顺序。
					tabIndex={-1}
					// 不用 disabled：禁用按钮会把点击漏给菜单项，变成打开该入口。
					aria-disabled={pinDisabled}
					title={pinned ? labels.unpin : pinDisabled ? labels.pinFull : labels.pin}
					aria-label={pinned ? labels.unpin : labels.pin}
					aria-pressed={pinned}
					// 焦点留在菜单项上，否则接着按回车会落到按钮。
					onMouseDown={(event) => event.preventDefault()}
					onClick={(event) => {
						event.stopPropagation();
						if (!pinDisabled) onTogglePin();
					}}
					className={cn(
						"flex size-5 shrink-0 items-center justify-center rounded-md",
						pinned
							? "text-primary hover:bg-foreground/10"
							: "text-muted-foreground opacity-0 group-hover/nav-row:opacity-100 group-data-highlighted/nav-row:opacity-100",
						!pinned && !pinDisabled && "hover:bg-foreground/10 hover:text-foreground",
						pinDisabled &&
							"cursor-not-allowed group-hover/nav-row:opacity-30 group-data-highlighted/nav-row:opacity-30",
					)}
				>
					<span
						aria-hidden="true"
						className={cn(pinned ? "icon-[solar--pin-bold]" : "icon-[solar--pin-linear]", "size-3.5")}
					/>
				</button>
			)}
		</DropdownMenuItem>
	);
}

/**
 * 「更多」菜单的内容，须放在 `DropdownMenuContent` 里：既是次要入口列表，也是**导航自定义面板**。
 * 置顶区与收纳区都在这里列出，可拖拽排序、可跨区拖拽、可点 pin 图标切换，也可以在项上按
 * Alt+↑ / Alt+↓ 移动（越过区的边界就进入另一区）。调整布局不关闭菜单，方便连续操作。
 */
export function SidebarNavMorePanel({
	canPinMore,
	drag,
	labels,
	moreItems,
	onItemClick,
	onItemIntent,
	onMove,
	onPin,
	onReset,
	onUnpin,
	pinnedItems,
}: SidebarNavMorePanelProps): JSX.Element {
	const nodes = useRef(new Map<string, HTMLDivElement>());
	const refocusKey = useRef<string | null>(null);

	// 键盘移动会让 React 重新插入该节点，浏览器随之丢掉焦点，这里还回去才能连续按。
	useLayoutEffect(() => {
		if (refocusKey.current === null) return;
		nodes.current.get(refocusKey.current)?.focus();
		refocusKey.current = null;
	}, [pinnedItems, moreItems]);

	const handleKeyDown = (event: KeyboardEvent<HTMLElement>, item: SidebarNavItem, region: SidebarNavRegion): void => {
		if (!event.altKey || (event.key !== "ArrowUp" && event.key !== "ArrowDown")) return;
		event.preventDefault();
		event.stopPropagation();
		if (item.locked === true) return;
		const list = region === "pinned" ? pinnedItems : moreItems;
		const index = list.findIndex((candidate) => candidate.key === item.key);
		const move = (toRegion: SidebarNavRegion, beforeKey: string | null): void => {
			refocusKey.current = item.key;
			onMove(item.key, toRegion, beforeKey);
		};
		if (event.key === "ArrowUp") {
			const previous = list[index - 1];
			if (previous && previous.locked !== true) move(region, previous.key);
			else if (region === "more" && canPinMore) move("pinned", null);
			return;
		}
		const next = list[index + 1];
		if (next && next.locked !== true) move(region, list[index + 2]?.key ?? null);
		else if (region === "pinned") move("more", moreItems[0]?.key ?? null);
	};

	const renderRegion = (region: SidebarNavRegion, items: readonly SidebarNavItem[], label: string): JSX.Element => {
		const dropAtEnd = drag.isDropAtEnd(region);
		const lastIndex = items.length - 1;
		// 末位锁定项（「更多选项」）之后没有落位，「落到末尾」的指示线要画在它**之前**。
		const lockedTail = items[lastIndex]?.locked === true;
		return (
			<>
				<DropdownMenuLabel>{label}</DropdownMenuLabel>
				{/* 空区也留一点高度，才能把项拖回来。 */}
				<div role="group" aria-label={label} className="relative min-h-2" {...drag.regionProps(region)}>
					{items.length === 0 && dropAtEnd ? <MenuDropLine className="top-1" /> : null}
					{items.map((item, index) => (
						<NavRow
							key={item.key}
							drag={drag}
							dropAfter={dropAtEnd && index === lastIndex && !lockedTail}
							dropBefore={
								drag.isDropBefore(item.key, region) || (dropAtEnd && index === lastIndex && lockedTail)
							}
							item={item}
							itemRef={(node) => {
								// 跨区移动时新节点可能先挂上、旧节点后卸下，只删自己登记的那个。
								if (!node) return;
								nodes.current.set(item.key, node);
								return () => {
									if (nodes.current.get(item.key) === node) nodes.current.delete(item.key);
								};
							}}
							labels={labels}
							onIntent={onItemIntent ? () => onItemIntent(item) : undefined}
							onKeyDown={(event) => handleKeyDown(event, item, region)}
							onSelect={() => onItemClick(item)}
							onTogglePin={() => (region === "pinned" ? onUnpin(item.key) : onPin(item.key))}
							pinDisabled={region === "more" && !canPinMore}
							region={region}
						/>
					))}
				</div>
			</>
		);
	};

	return (
		<>
			{/* 置顶区里被锁定的项（「新会话」）永远固定在侧栏顶部，不可拖、不可取消置顶，列在这里只是噪音。 */}
			{renderRegion(
				"pinned",
				pinnedItems.filter((item) => item.locked !== true),
				labels.pinnedTitle,
			)}
			{renderRegion("more", moreItems, labels.moreTitle)}
			<DropdownMenuSeparator />
			<DropdownMenuItem
				onSelect={(event) => {
					event.preventDefault();
					onReset();
				}}
			>
				<span aria-hidden="true" className="icon-[solar--restart-linear] size-3.5 shrink-0 text-muted-foreground" />
				<span className="min-w-0 flex-1 truncate">{labels.reset}</span>
			</DropdownMenuItem>
		</>
	);
}
