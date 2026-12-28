import {
	messageNoteEditorAtom,
	messageNotesByEntryAtom,
	type NumberedMessageNote,
} from "@shared/store/atoms";
import { Tooltip } from "@vetta-org/ui/tooltip";
import { useAtomValue, useSetAtom } from "jotai";
import { selectAtom } from "jotai/utils";
import { type RefObject, useLayoutEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import type { ConversationRowDecoratorProps } from "../../conversation-view";
import { isNoteRangeCurrent, locateNote, NOTE_CONTENT_ATTRIBUTE } from "./note-anchors";
import { setNoteHighlight } from "./note-highlights";

const NO_NOTES: readonly NumberedMessageNote[] = [];

/**
 * 每条消息外面的一层：标出正文范围，有批注时叠上编号。
 * 只订阅自己这条消息的批注，加一条批注不会重渲染其它消息；没有批注的消息不装任何监听。
 */
export function MessageNoteRow({ message, children }: ConversationRowDecoratorProps) {
	const contentRef = useRef<HTMLDivElement>(null);
	const entryId = message.entryId ?? message.id;
	// 回复还在生成时批注记的是临时 id，落盘后换成 entryId，两个都认。
	const notesAtom = useMemo(
		() => selectAtom(messageNotesByEntryAtom, (groups) => groups.get(entryId) ?? groups.get(message.id) ?? NO_NOTES),
		[entryId, message.id],
	);
	const notes = useAtomValue(notesAtom);
	return (
		<div className="relative">
			<div ref={contentRef} {...{ [NOTE_CONTENT_ATTRIBUTE]: entryId }}>
				{children}
			</div>
			{notes.length > 0 ? <NoteMarkers notes={notes} contentRef={contentRef} /> : null}
		</div>
	);
}

interface MarkerPosition {
	readonly x: number;
	readonly y: number;
}

function samePositions(left: ReadonlyMap<string, MarkerPosition>, right: ReadonlyMap<string, MarkerPosition>): boolean {
	if (left.size !== right.size) return false;
	for (const [id, position] of left) {
		const other = right.get(id);
		if (!other || other.x !== position.x || other.y !== position.y) return false;
	}
	return true;
}

/** 编号圆标用行内绝对定位，跟着消息一起滚动；只有正文变化或尺寸变化时才重算，一帧最多一次。 */
function NoteMarkers({
	notes,
	contentRef,
}: {
	readonly notes: readonly NumberedMessageNote[];
	readonly contentRef: RefObject<HTMLDivElement | null>;
}) {
	const { t } = useTranslation("chat");
	const openEditor = useSetAtom(messageNoteEditorAtom);
	const [positions, setPositions] = useState<ReadonlyMap<string, MarkerPosition>>(new Map());

	useLayoutEffect(() => {
		const content = contentRef.current;
		if (!content) return;
		const located = new Map<string, Range>();
		let frame = 0;
		const sync = (): void => {
			frame = 0;
			const origin = content.getBoundingClientRect();
			const next = new Map<string, MarkerPosition>();
			for (const { note } of notes) {
				const known = located.get(note.id);
				const range =
					known && isNoteRangeCurrent(known, content, note.anchor) ? known : locateNote(content, note.anchor);
				if (range) located.set(note.id, range);
				else located.delete(note.id);
				setNoteHighlight(note.id, range);
				const last = range?.getClientRects?.();
				const rect = last?.[last.length - 1];
				if (range) {
					next.set(note.id, {
						x: Math.round((rect?.right ?? origin.left) - origin.left),
						y: Math.round((rect?.top ?? origin.top) - origin.top),
					});
				}
			}
			setPositions((current) => (samePositions(current, next) ? current : next));
		};
		const schedule = (): void => {
			if (frame === 0) frame = requestAnimationFrame(sync);
		};
		sync();
		const mutations = new MutationObserver(schedule);
		mutations.observe(content, { childList: true, characterData: true, subtree: true });
		const resizes = new ResizeObserver(schedule);
		resizes.observe(content);
		return () => {
			if (frame !== 0) cancelAnimationFrame(frame);
			mutations.disconnect();
			resizes.disconnect();
			for (const { note } of notes) setNoteHighlight(note.id, null);
		};
	}, [notes, contentRef]);

	return notes.map(({ note, number }) => {
		const position = positions.get(note.id);
		if (!position) return null;
		return (
			<Tooltip
				key={note.id}
				content={
					<span className="line-clamp-6 max-w-64 whitespace-pre-wrap break-words">
						{note.comment || t("messageNotes.marker", { number })}
					</span>
				}
			>
				<button
					type="button"
					aria-label={t("messageNotes.marker", { number })}
					className="absolute z-10 flex h-4 min-w-4 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full bg-primary px-1 text-[10px] font-medium tabular-nums text-primary-foreground outline-none transition-opacity hover:opacity-85 focus-visible:ring-1 focus-visible:ring-ring"
					style={{ left: position.x, top: position.y }}
					onClick={(event) =>
						openEditor({ mode: "edit", note, near: event.currentTarget.getBoundingClientRect() })
					}
				>
					{number}
				</button>
			</Tooltip>
		);
	});
}
