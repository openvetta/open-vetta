import { selectionToText } from "@shared/lib/formula-selection";
import { type InputSegment, parseInputSegments, segmentsToText } from "@shared/lib/input-tokens";
import { focusInputRequestAtom, inputSegmentsAtom, inputValueAtom } from "@shared/store/atoms";
import { useSetAtom, useStore } from "jotai";
import { type MouseEvent, type RefObject, useCallback, useRef, useState } from "react";

export interface MessageSelectionMenuState {
	entryId?: string;
	origin?: HTMLElement;
	selectedText: string;
	/** 打开菜单那一刻的选区；菜单获得焦点后浏览器选区可能已经变了。 */
	range: Range;
	x: number;
	y: number;
}

function readSelectedTextInContainer(container: HTMLElement | null): string {
	const selection = window.getSelection();
	if (!selection || selection.isCollapsed || selection.rangeCount === 0) return "";
	const text = selectionToText(selection);
	if (!text) return "";
	const anchor = selection.anchorNode;
	if (!container || !anchor || !container.contains(anchor)) return "";
	return text;
}

export interface MessageSelectionContextMenuModel {
	selection: MessageSelectionMenuState | null;
	close: () => void;
	containerRef: RefObject<HTMLDivElement | null>;
	onCopy: () => void;
	onAddToInput: () => void;
	onContextMenuCapture: (event: MouseEvent<HTMLDivElement>) => void;
}

/**
 * Selection-based right-click menu state for the message list.
 * Only opens when the user has selected text inside the list.
 */
export function useMessageSelectionContextMenu(): MessageSelectionContextMenuModel {
	const store = useStore();
	const setFocusInputRequest = useSetAtom(focusInputRequestAtom);
	const containerRef = useRef<HTMLDivElement>(null);
	const [selection, setSelection] = useState<MessageSelectionMenuState | null>(null);

	const close = useCallback(() => setSelection(null), []);

	const onContextMenuCapture = useCallback((event: MouseEvent<HTMLDivElement>) => {
		const selectedText = readSelectedTextInContainer(containerRef.current);
		if (!selectedText) return;
		event.preventDefault();
		event.stopPropagation();
		const textSelection = window.getSelection();
		const anchor = textSelection?.anchorNode?.parentElement?.closest<HTMLElement>("[data-entry-id]");
		const focus = textSelection?.focusNode?.parentElement?.closest<HTMLElement>("[data-entry-id]");
		if (!textSelection || textSelection.rangeCount === 0) return;
		setSelection({
			selectedText,
			range: textSelection.getRangeAt(0).cloneRange(),
			x: event.clientX,
			y: event.clientY,
			entryId: anchor && anchor === focus ? anchor.dataset.entryId : undefined,
			origin: anchor ?? undefined,
		});
	}, []);

	const onCopy = useCallback(() => {
		const text = selection?.selectedText ?? "";
		close();
		if (!text) return;
		void navigator.clipboard.writeText(text).catch((error) => {
			console.warn("[useMessageSelectionContextMenu] copy failed", error);
		});
	}, [close, selection?.selectedText]);

	const onAddToInput = useCallback(() => {
		const text = selection?.selectedText ?? "";
		close();
		if (!text) return;
		// 接在草稿后面而不是替换：用户可能已经写了一半，或引用了文件、技能。
		const draft = store.get(inputValueAtom);
		const current = store.get(inputSegmentsAtom);
		const kept = segmentsToText(current) === draft ? current : parseInputSegments(draft).segments;
		const blank = draft.trim().length === 0;
		const next: InputSegment[] = blank ? [{ kind: "text", text }] : [...kept, { kind: "text", text: `\n${text}` }];
		store.set(inputSegmentsAtom, next);
		store.set(inputValueAtom, segmentsToText(next));
		setFocusInputRequest((prev) => prev + 1);
	}, [close, selection?.selectedText, setFocusInputRequest, store]);

	return {
		selection,
		close,
		containerRef,
		onCopy,
		onAddToInput,
		onContextMenuCapture,
	};
}
