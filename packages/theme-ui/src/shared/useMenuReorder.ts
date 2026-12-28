import { type DragEvent, type HTMLAttributes, type KeyboardEvent, useLayoutEffect, useRef, useState } from "react";

/** 自定义 MIME：避免与文件、会话等其他拖拽串台。 */
const DRAG_MIME = "application/x-vetta-menu-item";

/** 写进可排序菜单项的 `aria-keyshortcuts`。 */
export const MENU_REORDER_KEYSHORTCUTS = "Alt+ArrowUp Alt+ArrowDown";

type MenuReorderItemProps = Pick<
	HTMLAttributes<HTMLDivElement>,
	"draggable" | "onDragEnd" | "onDragOver" | "onDragStart" | "onDrop" | "onKeyDown"
> & { ref: (node: HTMLDivElement | null) => void };

export interface MenuReorder {
	/** 展开到第 `index` 个菜单项上。 */
	itemProps: (index: number) => MenuReorderItemProps;
	/** 该项正被拖动。 */
	isDragging: (index: number) => boolean;
	/** 落点横线画在该项的上缘还是下缘；没有落在这一项时为 null。 */
	dropEdge: (index: number) => "top" | "bottom" | null;
}

/**
 * 让菜单里的一组项可以排序：鼠标拖动，或在项上按 Alt+↑ / Alt+↓；都不关闭菜单，方便连续调整。
 * 只管行为，外观由调用方决定；`onMove` 把 `id` 移到 `beforeId` 之前，null 表示移到末尾。
 */
export function useMenuReorder(
	ids: readonly string[],
	onMove: (id: string, beforeId: string | null) => void,
): MenuReorder {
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
	});

	const reset = (): void => {
		setDraggingId(null);
		setDropBefore(undefined);
	};
	const targetOf = (event: DragEvent<HTMLElement>, index: number): string | null => {
		const rect = event.currentTarget.getBoundingClientRect();
		const after = event.clientY - rect.top > rect.height / 2;
		return ids[after ? index + 1 : index] ?? null;
	};
	const handleKeyDown = (event: KeyboardEvent<HTMLElement>, index: number): void => {
		if (!event.altKey || (event.key !== "ArrowUp" && event.key !== "ArrowDown")) return;
		event.preventDefault();
		event.stopPropagation();
		const up = event.key === "ArrowUp";
		if (up ? index === 0 : index === ids.length - 1) return;
		refocusId.current = ids[index];
		onMove(ids[index], ids[up ? index - 1 : index + 2] ?? null);
	};

	return {
		itemProps: (index) => {
			const id = ids[index];
			return {
				ref: (node) => {
					if (node) nodes.current.set(id, node);
					else nodes.current.delete(id);
				},
				draggable: true,
				onKeyDown: (event) => handleKeyDown(event, index),
				onDragStart: (event) => {
					event.dataTransfer.effectAllowed = "move";
					event.dataTransfer.setData(DRAG_MIME, id);
					setDraggingId(id);
				},
				onDragEnd: reset,
				onDragOver: (event) => {
					if (draggingId === null) return;
					event.preventDefault();
					event.dataTransfer.dropEffect = "move";
					setDropBefore(targetOf(event, index));
				},
				onDrop: (event) => {
					if (draggingId === null) return;
					event.preventDefault();
					const beforeId = targetOf(event, index);
					reset();
					if (beforeId !== draggingId) onMove(draggingId, beforeId);
				},
			};
		},
		isDragging: (index) => draggingId !== null && draggingId === ids[index],
		dropEdge: (index) => {
			if (dropBefore === ids[index]) return "top";
			return dropBefore === null && index === ids.length - 1 ? "bottom" : null;
		},
	};
}
