import { useShortcutScope } from "@shared/shortcuts";
import { FloatingPanel, FloatingPanelButton } from "@vetta-org/ui/floating-panel";
import { type RefObject, useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useTranslation } from "react-i18next";
import { clampToViewport } from "./floating-placement";
import { rangeInMessage } from "./note-anchors";

const GAP = 8;

export interface SelectionToolbarProps {
	readonly containerRef: RefObject<HTMLElement | null>;
	readonly onAddNote: (range: Range) => void;
	readonly onAsk: (range: Range) => void;
}

/**
 * 在一条消息里选完文字后，选区旁浮出的操作条。
 *
 * 状态留在这个组件里，出现和消失都不触发消息列表渲染。选取过程中什么都不算，
 * 松开鼠标才读一次选区；滚动监听只在操作条显示期间存在。
 */
export function SelectionToolbar({ containerRef, onAddNote, onAsk }: SelectionToolbarProps) {
	const [range, setRange] = useState<Range | null>(null);

	useEffect(() => {
		const container = containerRef.current;
		if (!container) return;
		let frame = 0;
		let selecting: AbortController | null = null;
		const stop = (): void => {
			selecting?.abort();
			selecting = null;
			cancelAnimationFrame(frame);
		};
		const onPointerDown = (event: PointerEvent): void => {
			stop();
			setRange(null);
			if (event.button !== 0) return;
			selecting = new AbortController();
			// 可能在消息区外面松手；选区要等这次点击处理完才是最终结果。
			const onPointerUp = (): void => {
				frame = requestAnimationFrame(() => {
					const selection = window.getSelection();
					if (!selection || selection.isCollapsed || selection.rangeCount === 0) return;
					const selected = selection.getRangeAt(0);
					if (!container.contains(selected.startContainer)) return;
					const target = rangeInMessage(selected);
					if (target && target.range.toString().trim() !== "") setRange(target.range.cloneRange());
				});
			};
			window.addEventListener("pointerup", onPointerUp, { capture: true, once: true, signal: selecting.signal });
		};
		container.addEventListener("pointerdown", onPointerDown, true);
		return () => {
			stop();
			container.removeEventListener("pointerdown", onPointerDown, true);
		};
	}, [containerRef]);

	if (!range) return null;
	const run = (action: (range: Range) => void) => () => {
		setRange(null);
		action(range);
	};
	return createPortal(
		<Toolbar
			range={range}
			containerRef={containerRef}
			onDismiss={() => setRange(null)}
			onAddNote={run(onAddNote)}
			onAsk={run(onAsk)}
		/>,
		document.body,
	);
}

function Toolbar({
	range,
	containerRef,
	onDismiss,
	onAddNote,
	onAsk,
}: {
	readonly range: Range;
	readonly containerRef: RefObject<HTMLElement | null>;
	readonly onDismiss: () => void;
	readonly onAddNote: () => void;
	readonly onAsk: () => void;
}) {
	const { t } = useTranslation("chat");
	const toolbarRef = useRef<HTMLDivElement>(null);
	const dismissRef = useRef(onDismiss);
	dismissRef.current = onDismiss;
	useShortcutScope({
		id: "message-selection-toolbar",
		kind: "overlay",
		bindings: [{ key: "escape", run: onDismiss }],
	});

	useLayoutEffect(() => {
		let frame = 0;
		const place = (): void => {
			frame = 0;
			const toolbar = toolbarRef.current;
			const container = containerRef.current;
			if (!toolbar || !container) return;
			// 所在消息被虚拟列表卸载。
			if (!range.startContainer.isConnected) return dismissRef.current();
			const target = range.getBoundingClientRect?.() ?? new DOMRect();
			const area = container.getBoundingClientRect();
			const size = { width: toolbar.offsetWidth, height: toolbar.offsetHeight };
			const outside = target.bottom < area.top || target.top > area.bottom;
			toolbar.style.visibility = outside ? "hidden" : "visible";
			if (outside) return;
			const above = target.top - GAP - size.height;
			const below = target.bottom + GAP;
			// 选区比可视区域还高时，上下都放不下，就停在可视区域顶部。
			const y = above >= area.top ? above : below + size.height <= area.bottom ? below : area.top + GAP;
			const point = clampToViewport(
				{ x: target.left + target.width / 2 - size.width / 2, y },
				size,
				{ width: window.innerWidth, height: window.innerHeight },
			);
			toolbar.style.translate = `${Math.round(point.x)}px ${Math.round(point.y)}px`;
		};
		const schedule = (): void => {
			if (frame === 0) frame = requestAnimationFrame(place);
		};
		const onSelectionChange = (): void => {
			if (window.getSelection()?.isCollapsed ?? true) dismissRef.current();
		};
		place();
		const listeners = new AbortController();
		document.addEventListener("scroll", schedule, { capture: true, passive: true, signal: listeners.signal });
		window.addEventListener("resize", schedule, { signal: listeners.signal });
		document.addEventListener("selectionchange", onSelectionChange, { signal: listeners.signal });
		return () => {
			listeners.abort();
			cancelAnimationFrame(frame);
		};
	}, [range, containerRef]);

	return (
		<FloatingPanel
			ref={toolbarRef}
			role="toolbar"
			aria-label={t("messageNotes.toolbar")}
			// 点按钮时选区不能先消失。
			onPointerDown={(event) => event.preventDefault()}
			onMouseDown={(event) => event.preventDefault()}
			className="fixed top-0 left-0 flex items-center gap-0.5 p-1"
		>
			<FloatingPanelButton onClick={onAddNote}>
				<span className="icon-[solar--pen-new-square-linear] h-3.5 w-3.5" aria-hidden />
				{t("messageNotes.addTitle")}
			</FloatingPanelButton>
			<FloatingPanelButton onClick={onAsk}>
				<span className="icon-[solar--chat-round-dots-linear] h-3.5 w-3.5" aria-hidden />
				{t("annotations.ask")}
			</FloatingPanelButton>
		</FloatingPanel>
	);
}
