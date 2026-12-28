import { DropdownMenuCheckboxItem } from "@vetta-org/ui/dropdown-menu";
import { cn } from "@vetta-org/ui/utils";
import type { JSX } from "react";
import { MENU_REORDER_KEYSHORTCUTS, useMenuReorder } from "./useMenuReorder";

export interface SortableMenuItem {
	id: string;
	label: string;
	checked: boolean;
}

export interface SortableMenuItemsProps {
	items: readonly SortableMenuItem[];
	/** 悬停提示，说明可以拖动或用键盘调整顺序。 */
	reorderHint: string;
	onCheckedChange: (id: string, checked: boolean) => void;
	/** 把 `id` 移到 `beforeId` 之前；null 表示移到末尾。 */
	onMove: (id: string, beforeId: string | null) => void;
}

/**
 * 菜单里可勾选、可排序的一组项。勾选和排序都不关闭菜单，方便连续调整；
 * 排序用鼠标拖动，或在项上按 Alt+↑ / Alt+↓。
 */
export function SortableMenuItems({ items, reorderHint, onCheckedChange, onMove }: SortableMenuItemsProps): JSX.Element {
	const reorder = useMenuReorder(
		items.map(({ id }) => id),
		onMove,
	);

	return (
		<>
			{items.map((item, index) => (
				<DropdownMenuCheckboxItem
					key={item.id}
					{...reorder.itemProps(index)}
					checked={item.checked}
					title={reorderHint}
					aria-keyshortcuts={MENU_REORDER_KEYSHORTCUTS}
					className={cn(reorder.isDragging(index) && "opacity-40")}
					onCheckedChange={(checked) => onCheckedChange(item.id, checked)}
					onSelect={(event) => event.preventDefault()}
				>
					{reorder.dropEdge(index) === "top" ? <MenuDropLine className="-top-px" /> : null}
					{reorder.dropEdge(index) === "bottom" ? <MenuDropLine className="-bottom-px" /> : null}
					<MenuDragHandle />
					<span className="min-w-0 flex-1 truncate">{item.label}</span>
				</DropdownMenuCheckboxItem>
			))}
		</>
	);
}

/** 可排序菜单项最左侧的拖动把手。 */
export function MenuDragHandle({ className }: { className?: string }): JSX.Element {
	return (
		<span
			aria-hidden="true"
			className={cn(
				"icon-[solar--hamburger-menu-linear] size-3.5 shrink-0 cursor-grab text-muted-foreground/50",
				className,
			)}
		/>
	);
}

/** 拖动时标出落点的横线，放在相对定位的菜单项里。 */
export function MenuDropLine({ className }: { className: string }): JSX.Element {
	return <span aria-hidden="true" className={cn("pointer-events-none absolute inset-x-1 h-px bg-primary", className)} />;
}
