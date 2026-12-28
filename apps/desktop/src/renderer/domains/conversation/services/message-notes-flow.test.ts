// @vitest-environment jsdom
import { ATTACHMENT_ONLY_PROMPT_TEXT, createConversationUserMessage } from "@shared/conversation";
import {
	clearCurrentSessionInputDraft,
	inputValueAtom,
	messageNoteEditorAtom,
	messageNotesAtom,
	switchSessionInputDraftScope,
} from "@shared/store/atoms";
import type { HistoryEntry } from "@vetta/runtime-core";
import { getDefaultStore } from "jotai";
import { afterEach, expect, it } from "vitest";
import {
	buildMessageNotesContext,
	MESSAGE_NOTES_CONTEXT,
	type MessageNote,
	messageNotesToMarkdown,
} from "../../../../shared/message-notes";
import { projectUserMessage } from "../components/message-list/userMessageProjection";
import { fullHistoryToChat } from "./chat-service";
import { planFailedResendRollback } from "./failed-resend-rollback";
import { restoreRecalledQueuedMessageToComposer } from "./queue-recall";
import { restoreStagedNewSessionSend, stageNewSessionSend } from "./staged-new-session-send";

const store = getDefaultStore();
const note: MessageNote = {
	id: "note-1",
	entryId: "reply-1",
	quote: "第一行\n$E=mc^2$",
	comment: "展开 <讲>",
	anchor: { start: 3, text: "第一行E=mc2" },
};

afterEach(() => {
	clearCurrentSessionInputDraft();
	switchSessionInputDraftScope(null);
});

it("批注跟着所属会话的草稿走，切走再切回还在，另一个会话看不到", () => {
	switchSessionInputDraftScope("a");
	store.set(messageNotesAtom, [note]);
	store.set(messageNoteEditorAtom, { mode: "edit", note, near: { left: 0, top: 0, right: 0, bottom: 0 } });
	switchSessionInputDraftScope("b");
	expect(store.get(messageNotesAtom)).toEqual([]);
	expect(store.get(messageNoteEditorAtom)).toBeNull();
	switchSessionInputDraftScope("a");
	expect(store.get(messageNotesAtom)).toEqual([note]);
});

it("只写批注不写正文也能发；发送失败时批注回到输入框", () => {
	switchSessionInputDraftScope("a");
	store.set(messageNotesAtom, [note]);
	const staged = stageNewSessionSend(undefined, "notes");
	expect(staged?.optimisticMessage.messageNotes).toEqual([note]);
	expect(store.get(messageNotesAtom)).toEqual([]);
	if (!staged) throw new Error("note-only send was rejected");
	restoreStagedNewSessionSend(staged);
	expect(store.get(messageNotesAtom)).toEqual([note]);
});

it("模型看到编号、原文和评论，尖括号被转义；重新打开会话后批注还在那条消息上", () => {
	const record = buildMessageNotesContext([note], "user-1");
	expect(record.content).toContain('Note 1: {"passage":"第一行\\n$E=mc^2$","comment":"展开 \\u003c讲\\u003e"}');
	const history: HistoryEntry[] = [
		{
			type: "custom_marker",
			customType: MESSAGE_NOTES_CONTEXT,
			details: record.metadata,
			timestamp: "2026-12-28T00:00:00Z",
		},
		{
			type: "message",
			entryId: "entry-1",
			messageId: "user-1",
			message: { role: "user", content: [{ type: "text", text: ATTACHMENT_ONLY_PROMPT_TEXT }], timestamp: 1 },
		},
		{
			type: "message",
			entryId: "entry-2",
			messageId: "user-2",
			message: { role: "user", content: [{ type: "text", text: "下一条" }], timestamp: 2 },
		},
	];
	const [first, second] = fullHistoryToChat(history).filter((item) => item.kind === "user");
	expect(first).toMatchObject({ messageNotes: [note] });
	expect(second).not.toHaveProperty("messageNotes");
	if (first?.kind !== "user") throw new Error("user message missing");
	expect(projectUserMessage(first).copyText).toBe("> 第一行\n> $E=mc^2$\n\n展开 <讲>");
	expect(messageNotesToMarkdown([{ ...note, comment: "" }])).toBe("> 第一行\n> $E=mc^2$");
});

it("撤回排队中的消息时，批注和正文一起回到输入框", () => {
	restoreRecalledQueuedMessageToComposer("runtime", {
		id: "queued-1",
		messageId: "user-1",
		text: "照这个改",
		context: [buildMessageNotesContext([note], "user-1")],
	});
	expect(store.get(inputValueAtom)).toBe("照这个改");
	expect(store.get(messageNotesAtom)).toEqual([note]);
});

it("失败后换了批注再发，不当成原样重发删掉前一条", () => {
	const messages = [
		createConversationUserMessage({ id: "u", entryId: "e", text: "", messageNotes: [note] }),
		{
			id: "a",
			turnId: "a",
			authorId: "assistant",
			kind: "agent" as const,
			role: "assistant" as const,
			phase: "failed" as const,
			blocks: [{ type: "error" as const, id: "err", text: "rejected", kind: "quota" as const }],
		},
	];
	expect(planFailedResendRollback(messages, "", [note])).toEqual({ entryId: "e", truncateFrom: 0 });
	expect(planFailedResendRollback(messages, "", [{ ...note, comment: "换个说法" }])).toBeNull();
});
