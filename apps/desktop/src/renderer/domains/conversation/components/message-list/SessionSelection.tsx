import { rangeToText } from "@shared/lib/formula-selection";
import { messageNoteEditorAtom } from "@shared/store/atoms";
import type { ContextMenuNode } from "@vetta-org/theme-ui/shared";
import { ContextMenuView } from "@vetta-org/theme-ui/shared";
import { useSetAtom } from "jotai";
import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { useMessageSelectionContextMenu } from "../../hooks/useMessageSelectionContextMenu";
import { useAnnotations } from "../annotations/AnnotationScope";
import { MessageNoteEditor } from "../message-notes/MessageNoteEditor";
import { createMessageNote, rangeInMessage } from "../message-notes/note-anchors";
import { setNoteHighlight } from "../message-notes/note-highlights";
import { SelectionToolbar } from "../message-notes/SelectionToolbar";

const MAX_QUESTION_QUOTE = 20000;

/** Selection-to-composer is a session capability, not a feed capability. */
export function SessionSelection({ children }: { children: ReactNode }) {
	const menu = useMessageSelectionContextMenu();
	// 没有问答能力说明显示的不是当前会话，批注也没有可以附上去的输入框。
	const annotations = useAnnotations();
	const openEditor = useSetAtom(messageNoteEditorAtom);
	const { t } = useTranslation("chat");
	const selection = menu.selection;
	const addNote = (range: Range): void => {
		const created = createMessageNote(range);
		if (!created) return;
		// 输入评论时浏览器选区会消失，先换成批注高亮，用户仍看得到在批注哪一段。
		setNoteHighlight(created.note.id, created.range);
		openEditor({
			mode: "create",
			note: created.note,
			near: created.range.getBoundingClientRect?.() ?? new DOMRect(),
		});
	};
	const askAbout = (range: Range): void => {
		const row = range.startContainer.parentElement?.closest<HTMLElement>("[data-entry-id]");
		if (row?.dataset.entryId)
			annotations?.ask(row.dataset.entryId, rangeToText(range).slice(0, MAX_QUESTION_QUOTE), row);
	};
	const items: ContextMenuNode[] = selection
		? [
				{
					kind: "item",
					id: "copy",
					label: t("messageList.selectionContextMenu.copy"),
					iconClassName: "icon-[solar--copy-linear]",
					onSelect: menu.onCopy,
				},
				{
					kind: "item",
					id: "add-to-input",
					label: t("messageList.selectionContextMenu.addToInput"),
					iconClassName: "icon-[solar--text-field-focus-linear]",
					onSelect: menu.onAddToInput,
				},
				...(annotations && rangeInMessage(selection.range)
					? [
							{
								kind: "item" as const,
								id: "add-note",
								label: t("messageNotes.addTitle"),
								iconClassName: "icon-[solar--pen-new-square-linear]",
								onSelect: () => {
									menu.close();
									addNote(selection.range);
								},
							},
						]
					: []),
				...(annotations && selection.entryId
					? [
							{
								kind: "item" as const,
								id: "ask",
								label: t("annotations.ask"),
								iconClassName: "icon-[solar--chat-round-dots-linear]",
								onSelect: () => {
									const selected = menu.selection;
									menu.close();
									if (selected?.entryId)
										annotations.ask(
											selected.entryId,
											selected.selectedText.slice(0, MAX_QUESTION_QUOTE),
											selected.origin ?? null,
										);
								},
							},
						]
					: []),
			]
		: [];
	return (
		<div
			className="flex min-h-0 flex-1 flex-col"
			ref={menu.containerRef}
			onContextMenuCapture={menu.onContextMenuCapture}
		>
			{children}
			{selection ? (
				<ContextMenuView items={items} onClose={menu.close} x={selection.x} y={selection.y} />
			) : null}
			{annotations ? (
				<>
					<SelectionToolbar containerRef={menu.containerRef} onAddNote={addNote} onAsk={askAbout} />
					<MessageNoteEditor />
				</>
			) : null}
		</div>
	);
}
