import { atom } from "jotai";
import type { MessageNote } from "../../../shared/message-notes";

/** 当前输入框里等着随下一条消息发出的批注，顺序即编号。 */
export const messageNotesAtom = atom<MessageNote[]>([]);

export interface NumberedMessageNote {
	readonly note: MessageNote;
	readonly number: number;
}

/** 按所在消息分组，消息行只订阅自己那一组。 */
export const messageNotesByEntryAtom = atom<ReadonlyMap<string, readonly NumberedMessageNote[]>>((get) => {
	const groups = new Map<string, NumberedMessageNote[]>();
	get(messageNotesAtom).forEach((note, index) => {
		const group = groups.get(note.entryId);
		if (group) group.push({ note, number: index + 1 });
		else groups.set(note.entryId, [{ note, number: index + 1 }]);
	});
	return groups;
});

export interface NoteEditorPlacement {
	readonly left: number;
	readonly top: number;
	readonly right: number;
	readonly bottom: number;
}

/** 打开着的批注小窗；同一时刻只有一个。 */
export interface MessageNoteEditorState {
	readonly mode: "create" | "edit";
	readonly note: MessageNote;
	/** 小窗要避开的区域（选区或编号圆标），视口坐标。 */
	readonly near: NoteEditorPlacement;
}

export const messageNoteEditorAtom = atom<MessageNoteEditorState | null>(null);

/** 请求输入框按「按下回车」发送当前草稿；与 focusInputRequestAtom 一样是递增计数。 */
export const submitInputRequestAtom = atom(0);
