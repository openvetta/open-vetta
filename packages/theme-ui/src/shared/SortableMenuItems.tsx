import { DropdownMenuCheckboxItem } from "@vetta-org/ui/dropdown-menu";
import { cn } from "@vetta-org/ui/utils";
import { type DragEvent, type JSX, type KeyboardEvent, useLayoutEffect, useRef, useState } from "react";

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

/** 自定义 MIME：避免与文件、会话等其他拖拽串台。 */
const DRAG_MIME = "application/x-vetta-menu-item";

/**
 * 菜单里可勾选、可排序的一组项。勾选和排序都不关闭菜单，方便连续调整；
 * 排序用鼠标拖动，或在项上按 Alt+↑ / Alt+↓。
 */
export function SortableMenuItems({ items, reorderHint, onCheckedChange, onMove }: SortableMenuItemsProps): JSX.Element {
	const [draggingId, setDraggingId] = useState<string | null>(null);
	/** undefined 表示没有落点；null 表示末尾。 */
	const [dropBefore, setDropBefore] = useState<string | null | undefined>(undefined);
	const nodes = useRef(new Map<string, HTMLDivElement>());
	const refocusId = useRef<string | null>(null);

	// 键盘移动会让 React 重新插入该节点，浏览器随之丢掉焦点，这里还回去才能连续按。
	useLayoutEffect(() => {
		if (refocusId.current === null) return;
		nodes.current.get(refocusId.current)?.focus();
		refocusId.current = null;
	}, [items]);

	const reset = (): void => {
		setDraggingId(null);
		setDropBefore(undefined);
	};
	const targetOf = (event: DragEvent<HTMLElement>, index: number): string | null => {
		const rect = event.currentTarget.getBoundingClientRect();
		const after = event.clientY - rect.top > rect.height / 2;
		return items[after ? index + 1 : index]?.id ?? null;
	};
	const handleKeyDown = (event: KeyboardEvent<HTMLElement>, index: number): void => {
		if (!event.altKey || (event.key !== "ArrowUp" && event.key !== "ArrowDown")) return;
		event.preventDefault();
		event.stopPropagation();
		const up = event.key === "ArrowUp";
		if (up ? index === 0 : index === items.length - 1) return;
		refocusId.current = items[index].id;
		onMove(items[index].id, items[up ? index - 1 : index + 2]?.id ?? null);
	};

	return (
		<>
			{items.map((item, index) => (
				<DropdownMenuCheckboxItem
					key={item.id}
					ref={(node) => {
						if (node) nodes.current.set(item.id, node);
						else nodes.current.delete(item.id);
					}}
					checked={item.checked}
					title={reorderHint}
					aria-keyshortcuts="Alt+ArrowUp Alt+ArrowDown"
					className={cn(draggingId === item.id && "opacity-40")}
					onCheckedChange={(checked) => onCheckedChange(item.id, checked)}
					onSelect={(event) => event.preventDefault()}
					onKeyDown={(event) => handleKeyDown(event, index)}
					draggable
					onDragStart={(event) => {
						event.dataTransfer.effectAllowed = "move";
						event.dataTransfer.setData(DRAG_MIME, item.id);
						setDraggingId(item.id);
					}}
					onDragEnd={reset}
					onDragOver={(event) => {
						if (draggingId === null) return;
						event.preventDefault();
						event.dataTransfer.dropEffect = "move";
						setDropBefore(targetOf(event, index));
					}}
					onDrop={(event) => {
						if (draggingId === null) return;
						event.preventDefault();
						const beforeId = targetOf(event, index);
						reset();
						if (beforeId !== draggingId) onMove(draggingId, beforeId);
					}}
				>
					{dropBefore === item.id ? <MenuDropLine className="-top-px" /> : null}
					{dropBefore === null && index === items.length - 1 ? <MenuDropLine className="-bottom-px" /> : null}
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
