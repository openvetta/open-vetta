import { Button } from "@shared/components/ui/button";
import { useShortcutScope } from "@shared/shortcuts";
import {
	focusInputRequestAtom,
	type MessageNoteEditorState,
	messageNoteEditorAtom,
	messageNotesAtom,
	submitInputRequestAtom,
} from "@shared/store/atoms";
import { FloatingPanel, FloatingPanelButton } from "@vetta-org/ui/floating-panel";
import { useAtom, useSetAtom, useStore } from "jotai";
import { type PointerEvent as ReactPointerEvent, useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useTranslation } from "react-i18next";
import { MAX_NOTE_COMMENT_LENGTH } from "../../../../../shared/message-notes";
import { setNoteHighlight } from "./note-highlights";
import { clampToViewport, type FloatingPoint, placeBeside } from "./floating-placement";

/** 写批注的小窗。没有遮罩，可以拖开、可以照常滚动和选择后面的对话。 */
export function MessageNoteEditor() {
	const [editor, setEditor] = useAtom(messageNoteEditorAtom);
	if (!editor) return null;
	return createPortal(
		<NoteEditorWindow key={editor.note.id} editor={editor} onClose={() => setEditor(null)} />,
		document.body,
	);
}

function viewportSize() {
	return { width: window.innerWidth, height: window.innerHeight };
}

/** 位置直接写进 translate，拖动过程不经过 React 渲染。 */
function useFloatingWindow(near: MessageNoteEditorState["near"]) {
	const windowRef = useRef<HTMLDivElement>(null);
	const position = useRef<FloatingPoint>({ x: 0, y: 0 });
	const move = (next: FloatingPoint): void => {
		const element = windowRef.current;
		if (!element) return;
		position.current = clampToViewport(
			next,
			{ width: element.offsetWidth, height: element.offsetHeight },
			viewportSize(),
		);
		element.style.translate = `${position.current.x}px ${position.current.y}px`;
	};
	const moveRef = useRef(move);
	moveRef.current = move;
	useLayoutEffect(() => {
		const element = windowRef.current;
		if (!element) return;
		moveRef.current(
			placeBeside(near, { width: element.offsetWidth, height: element.offsetHeight }, viewportSize()),
		);
	}, [near]);
	useEffect(() => {
		const keepVisible = (): void => moveRef.current(position.current);
		window.addEventListener("resize", keepVisible);
		return () => window.removeEventListener("resize", keepVisible);
	}, []);
	const onDragStart = (event: ReactPointerEvent<HTMLElement>): void => {
		if (event.button !== 0 || (event.target instanceof Element && event.target.closest("button"))) return;
		event.preventDefault();
		const handle: HTMLElement = event.currentTarget;
		const offset = { x: event.clientX - position.current.x, y: event.clientY - position.current.y };
		const drag = new AbortController();
		const end = (): void => drag.abort();
		handle.setPointerCapture?.(event.pointerId);
		handle.addEventListener(
			"pointermove",
			(moved) => moveRef.current({ x: moved.clientX - offset.x, y: moved.clientY - offset.y }),
			{ signal: drag.signal },
		);
		handle.addEventListener("pointerup", end, { signal: drag.signal });
		handle.addEventListener("pointercancel", end, { signal: drag.signal });
	};
	return { windowRef, onDragStart };
}

function NoteEditorWindow({
	editor,
	onClose,
}: {
	readonly editor: MessageNoteEditorState;
	readonly onClose: () => void;
}) {
	const { t } = useTranslation("chat");
	const store = useStore();
	const requestFocus = useSetAtom(focusInputRequestAtom);
	const [comment, setComment] = useState(editor.note.comment);
	const fieldRef = useRef<HTMLTextAreaElement>(null);
	const { windowRef, onDragStart } = useFloatingWindow(editor.near);
	const creating = editor.mode === "create";

	useEffect(() => {
		const field = fieldRef.current;
		field?.focus({ preventScroll: true });
		field?.setSelectionRange(field.value.length, field.value.length);
	}, []);

	// 新建时选区由 startMessageNote 先高亮；没保存就关掉时撤下，保存后由消息行接手。
	const noteId = editor.note.id;
	useEffect(
		() => () => {
			if (!store.get(messageNotesAtom).some((note) => note.id === noteId)) setNoteHighlight(noteId, null);
		},
		[noteId, store],
	);

	const close = (): void => {
		onClose();
		requestFocus((count) => count + 1);
	};
	const save = (): void => {
		const note = { ...editor.note, comment: comment.trim() };
		store.set(messageNotesAtom, (notes) =>
			notes.some((item) => item.id === note.id)
				? notes.map((item) => (item.id === note.id ? note : item))
				: [...notes, note],
		);
		if (creating) window.getSelection()?.removeAllRanges();
		close();
	};
	const saveAndSend = (): void => {
		save();
		store.set(submitInputRequestAtom, (count) => count + 1);
	};
	const remove = (): void => {
		store.set(messageNotesAtom, (notes) => notes.filter((item) => item.id !== editor.note.id));
		close();
	};
	useShortcutScope({
		id: "message-note-editor",
		kind: "overlay",
		bindings: [
			{ key: "escape", run: close },
			{
				key: "mod+enter",
				run: (event) => {
					if (event.target === fieldRef.current) saveAndSend();
				},
			},
		],
	});

	return (
		<FloatingPanel
			ref={windowRef}
			role="dialog"
			aria-label={t(creating ? "messageNotes.addTitle" : "messageNotes.editTitle")}
			className="fixed top-0 left-0 flex w-88 flex-col gap-3 rounded-2xl p-4"
		>
			{/* 引文就是标题：说明在批注哪一段，同时是拖动区。负边距把可抓的范围扩到面板边缘。 */}
			<header
				onPointerDown={onDragStart}
				className="-mx-4 -mt-4 flex cursor-grab touch-none select-none items-start gap-3 px-4 pt-4 active:cursor-grabbing"
			>
				<blockquote className="line-clamp-2 min-w-0 flex-1 break-words text-[12px] leading-5 text-muted-foreground">
					{editor.note.quote}
				</blockquote>
				<FloatingPanelButton
					aria-label={t("messageNotes.close")}
					onClick={close}
					className="-mt-1 -mr-1.5 size-7 shrink-0 justify-center p-0 text-muted-foreground"
				>
					<span className="icon-[mdi--close] h-3.5 w-3.5" aria-hidden />
				</FloatingPanelButton>
			</header>
			<form
				className="flex flex-col gap-4"
				onSubmit={(event) => {
					event.preventDefault();
					save();
				}}
			>
				<textarea
					ref={fieldRef}
					value={comment}
					maxLength={MAX_NOTE_COMMENT_LENGTH}
					rows={2}
					aria-label={t("messageNotes.comment")}
					placeholder={t("messageNotes.placeholder")}
					onChange={(event) => setComment(event.target.value)}
					onKeyDown={(event) => {
						const plainEnter =
							event.key === "Enter" && !event.shiftKey && !event.metaKey && !event.ctrlKey && !event.altKey;
						if (!plainEnter || event.nativeEvent.isComposing || event.keyCode === 229) return;
						event.preventDefault();
						save();
					}}
					className="field-sizing-content max-h-48 min-h-18 w-full resize-none bg-transparent text-[14px] leading-6 text-foreground outline-none placeholder:text-muted-foreground/60"
				/>
				<div className="flex items-center gap-2">
					{creating ? null : (
						<FloatingPanelButton onClick={remove} className="-ml-2 text-muted-foreground">
							{t("messageNotes.remove")}
						</FloatingPanelButton>
					)}
					<span className="flex-1" />
					<FloatingPanelButton onClick={saveAndSend} className="px-2.5 text-muted-foreground hover:text-foreground">
						{t("messageNotes.send")}
					</FloatingPanelButton>
					<Button type="submit" variant="primary" size="sm">
						{t(creating ? "messageNotes.add" : "messageNotes.save")}
					</Button>
				</div>
			</form>
		</FloatingPanel>
	);
}
