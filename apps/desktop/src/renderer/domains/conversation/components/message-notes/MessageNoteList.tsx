import { Button } from "@shared/components/ui/button";
import { Popover, PopoverBubbleContent, PopoverTrigger } from "@shared/components/ui/popover";
import { chatMessagesAtom, messageNoteEditorAtom, messageNotesAtom, pendingScrollToEntryAtom } from "@shared/store/atoms";
import { useAtom, useSetAtom, useStore } from "jotai";
import { type ReactNode, useCallback, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import type { MessageNote } from "../../../../../shared/message-notes";
import { getNoteRange } from "./note-highlights";

/** 回到批注的原文：还在页面上就滚到那一段，否则先滚到那条消息。 */
function useLocateNote(): (note: MessageNote) => void {
	const store = useStore();
	return useCallback(
		(note) => {
			const element = getNoteRange(note.id)?.startContainer.parentElement;
			if (element) {
				element.scrollIntoView({ block: "center" });
				return;
			}
			const source = store
				.get(chatMessagesAtom)
				.find((message) => message.entryId === note.entryId || message.id === note.entryId);
			if (source) store.set(pendingScrollToEntryAtom, { entryId: source.entryId ?? source.id });
		},
		[store],
	);
}

function NoteListPopover({
	notes,
	children,
}: {
	readonly notes: readonly MessageNote[];
	readonly children?: (note: MessageNote, close: () => void) => ReactNode;
}) {
	const { t } = useTranslation("chat");
	const locate = useLocateNote();
	const [open, setOpen] = useState(false);
	// 关掉列表是为了去别处（原文或批注小窗），焦点不能再被抢回按钮上。
	const handingOff = useRef(false);
	const close = (): void => {
		handingOff.current = true;
		setOpen(false);
	};
	return (
		<Popover open={open} onOpenChange={setOpen}>
			<PopoverTrigger asChild>
				<Button variant="field" size="sm">
					<span className="icon-[solar--pen-new-square-linear] h-3.5 w-3.5" aria-hidden />
					{t("messageNotes.count", { count: notes.length })}
				</Button>
			</PopoverTrigger>
			<PopoverBubbleContent
				align="start"
				// 批注文字压在消息上方，底色调到接近不透明，与待办清单一致。
				surfaceOpacity={0.95}
				className="w-80"
				onCloseAutoFocus={(event) => {
					if (handingOff.current) event.preventDefault();
					handingOff.current = false;
				}}
			>
				<ol className="flex max-h-80 flex-col gap-1 overflow-y-auto p-2">
					{notes.map((note, index) => (
						<li key={note.id} className="flex items-start gap-1 rounded-lg transition-colors hover:bg-foreground/[0.06] dark:hover:bg-foreground/10">
							<button
								type="button"
								title={t("messageNotes.locate")}
								onClick={() => {
									close();
									locate(note);
								}}
								className="flex min-w-0 flex-1 items-start gap-2 rounded-lg px-2.5 py-2.5 text-left outline-none focus-visible:bg-foreground/[0.06]"
							>
								<span className="w-4 shrink-0 text-[12px] leading-5 tabular-nums text-primary">{index + 1}</span>
								<span className="flex min-w-0 flex-col gap-0.5">
									<span className="line-clamp-2 break-words text-[12px] leading-5 text-muted-foreground">
										{note.quote}
									</span>
									{note.comment ? (
										<span className="line-clamp-4 whitespace-pre-wrap break-words text-[13px] leading-5 text-foreground">
											{note.comment}
										</span>
									) : null}
								</span>
							</button>
							{children?.(note, close)}
						</li>
					))}
				</ol>
			</PopoverBubbleContent>
		</Popover>
	);
}

/** 输入框上方：等着发出的批注，可以逐条编辑、删除，或全部清空。 */
export function DraftMessageNotes() {
	const { t } = useTranslation("chat");
	const [notes, setNotes] = useAtom(messageNotesAtom);
	const openEditor = useSetAtom(messageNoteEditorAtom);
	if (notes.length === 0) return null;
	return (
		<div className="flex items-center gap-0.5">
			<NoteListPopover notes={notes}>
				{(note, close) => (
					<div className="flex shrink-0 py-2 pr-1.5">
						<Button
							variant="ghost"
							size="icon-xs"
							aria-label={t("messageNotes.edit")}
							title={t("messageNotes.edit")}
							onClick={(event) => {
								const near = event.currentTarget.getBoundingClientRect();
								close();
								openEditor({ mode: "edit", note, near });
							}}
						>
							<span className="icon-[solar--pen-2-linear] h-3.5 w-3.5" aria-hidden />
						</Button>
						<Button
							variant="ghost"
							size="icon-xs"
							aria-label={t("messageNotes.remove")}
							title={t("messageNotes.remove")}
							onClick={() => setNotes((current) => current.filter((item) => item.id !== note.id))}
						>
							<span className="icon-[solar--trash-bin-trash-linear] h-3.5 w-3.5" aria-hidden />
						</Button>
					</div>
				)}
			</NoteListPopover>
			<Button
				variant="ghost"
				size="icon-xs"
				aria-label={t("messageNotes.clear")}
				title={t("messageNotes.clear")}
				onClick={() => setNotes([])}
			>
				<span className="icon-[mdi--close] h-3.5 w-3.5" aria-hidden />
			</Button>
		</div>
	);
}

/** 已发送的消息上方：随它发出的批注，只看不改。 */
export function SentMessageNotes({ notes }: { readonly notes: readonly MessageNote[] }) {
	return <NoteListPopover notes={notes} />;
}
