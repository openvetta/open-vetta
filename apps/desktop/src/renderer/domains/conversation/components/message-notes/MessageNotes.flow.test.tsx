// @vitest-environment jsdom
import { RendererMarkdownScope } from "@shared/components/RendererMarkdownScope";
import type { ChatConversationItem } from "@shared/store/atoms";
import {
	activeSessionAtom,
	chatMessagesAtom,
	inputValueAtom,
	messageNotesAtom,
	pendingScrollToEntryAtom,
	submitInputRequestAtom,
} from "@shared/store/atoms";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createStore, Provider } from "jotai";
import type { ReactNode } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { SessionConversation } from "../../session-conversation/SessionConversation";
import { DraftMessageNotes } from "./MessageNoteList";
import { getNoteRange } from "./note-highlights";

vi.mock("react-i18next", () => ({
	useTranslation: () => ({
		t: (key: string, values?: Record<string, unknown>) => (values ? `${key} ${Object.values(values).join()}` : key),
	}),
}));
// jsdom has no layout: replace only the external virtualizer, preserving the real feed and rows.
vi.mock("react-virtuoso", () => ({
	Virtuoso: ({
		data,
		itemContent,
	}: {
		data: readonly ChatConversationItem[];
		itemContent: (index: number, item: ChatConversationItem) => ReactNode;
	}) => (
		<div>
			{data.map((item, index) => (
				<div key={item.id}>{itemContent(index, item)}</div>
			))}
		</div>
	),
}));

const session = { cwd: "/project", sessionPath: "/history/session.jsonl", runtimeId: "runtime" };
const reply = (id: string, text: string): ChatConversationItem => ({
	id,
	entryId: id,
	turnId: id,
	authorId: "assistant",
	kind: "agent",
	role: "assistant",
	phase: "completed",
	text,
	blocks: [{ type: "text", id: `${id}-text`, text }],
});
const FIRST = "队列保证先进先出。";
const SECOND = "栈是后进先出。";

beforeEach(() => {
	// jsdom 没有 PointerEvent，回退成的普通事件会丢掉按键和坐标。
	vi.stubGlobal("PointerEvent", MouseEvent);
	vi.stubGlobal(
		"ResizeObserver",
		class {
			observe() {}
			unobserve() {}
			disconnect() {}
		},
	);
	Object.assign(window, {
		vetta: {
			messageAnnotations: { list: async () => [], onChanged: () => () => {} },
			session: { listSandboxGrants: async () => [] },
			models: { get: async () => ({ providers: {} }) },
		},
	});
});
afterEach(() => {
	cleanup();
	window.getSelection()?.removeAllRanges();
	vi.unstubAllGlobals();
});

async function mount() {
	const store = createStore();
	store.set(activeSessionAtom, session);
	store.set(inputValueAtom, "主草稿");
	store.set(chatMessagesAtom, [reply("reply-1", FIRST), reply("reply-2", SECOND)]);
	render(
		<Provider store={store}>
			<RendererMarkdownScope
				value={{
					theme: "dark",
					labels: { copy: "Copy", copied: "Copied" },
					getFileIconClass: () => "",
					onOpenFile: () => {},
					onOpenUrl: () => {},
				}}
			>
				<SessionConversation
					sessionId={session.sessionPath}
					workspace={{ id: session.cwd, cwd: session.cwd, runtimeIds: [session.runtimeId] }}
				/>
				<DraftMessageNotes />
			</RendererMarkdownScope>
		</Provider>,
	);
	await screen.findByText(FIRST);
	return store;
}

function textNode(text: string): Text {
	const walker = document.createTreeWalker(screen.getByText(text), NodeFilter.SHOW_TEXT);
	return walker.nextNode() as Text;
}

/** 像用户一样按下、拖选、松手；松手后操作条才出现。 */
async function dragSelect(text: string, start: number, end: number) {
	const node = textNode(text);
	const element = node.parentElement as HTMLElement;
	fireEvent.pointerDown(element, { button: 0 });
	const range = document.createRange();
	range.setStart(node, start);
	range.setEnd(node, end);
	window.getSelection()?.removeAllRanges();
	window.getSelection()?.addRange(range);
	expect(screen.queryByRole("toolbar", { name: "messageNotes.toolbar" })).toBeNull();
	fireEvent.pointerUp(element, { button: 0 });
	return screen.findByRole("toolbar", { name: "messageNotes.toolbar" });
}

async function annotate(user: ReturnType<typeof userEvent.setup>, text: string, start: number, end: number, comment: string) {
	await dragSelect(text, start, end);
	await user.click(screen.getByRole("button", { name: "messageNotes.addTitle" }));
	const field = await screen.findByRole("textbox", { name: "messageNotes.comment" });
	expect(document.activeElement).toBe(field);
	if (comment) await user.type(field, comment);
	await user.keyboard("{Enter}");
	await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
}

it("在不同回复里连续批注，原文留下编号，输入框上方汇总，主草稿不受影响", async () => {
	const user = userEvent.setup();
	const store = await mount();
	await annotate(user, FIRST, 0, 2, "举个例子");
	await annotate(user, SECOND, 0, 1, "");

	expect(store.get(messageNotesAtom)).toMatchObject([
		{ entryId: "reply-1", quote: "队列", comment: "举个例子" },
		{ entryId: "reply-2", quote: "栈", comment: "" },
	]);
	expect(store.get(inputValueAtom)).toBe("主草稿");
	expect((await screen.findByRole("button", { name: "messageNotes.marker 1" })).textContent).toBe("1");
	expect(screen.getByRole("button", { name: "messageNotes.marker 2" })).toBeTruthy();
	const [first] = store.get(messageNotesAtom);
	expect(getNoteRange(first.id)?.toString()).toBe("队列");

	await user.click(screen.getByRole("button", { name: "messageNotes.count 2" }));
	expect(await screen.findByText("举个例子")).toBeTruthy();
	await user.click(screen.getAllByRole("button", { name: "messageNotes.remove" })[0]);
	// 删掉第一条后，剩下的重新从 1 编号。
	expect(store.get(messageNotesAtom)).toHaveLength(1);
	await waitFor(() => expect(screen.queryByText("2", { selector: "button" })).toBeNull());
	expect(getNoteRange(first.id)).toBeNull();
});

it("点编号可以改批注；取消新批注不留下任何东西", async () => {
	const user = userEvent.setup();
	const store = await mount();
	await annotate(user, FIRST, 0, 2, "旧");
	await user.click(await screen.findByRole("button", { name: "messageNotes.marker 1" }));
	const field = await screen.findByRole("textbox", { name: "messageNotes.comment" });
	await user.clear(field);
	await user.type(field, "第一行{Shift>}{Enter}{/Shift}第二行");
	await user.click(screen.getByRole("button", { name: "messageNotes.save" }));
	expect(store.get(messageNotesAtom)).toMatchObject([{ quote: "队列", comment: "第一行\n第二行" }]);

	await dragSelect(SECOND, 0, 1);
	await user.click(screen.getByRole("button", { name: "messageNotes.addTitle" }));
	await user.type(await screen.findByRole("textbox", { name: "messageNotes.comment" }), "不要了");
	await user.keyboard("{Escape}");
	await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
	expect(store.get(messageNotesAtom)).toHaveLength(1);
});

it("「直接发送」先存下批注，再请输入框发送一次", async () => {
	const user = userEvent.setup();
	const store = await mount();
	await dragSelect(FIRST, 0, 2);
	await user.click(screen.getByRole("button", { name: "messageNotes.addTitle" }));
	await user.type(await screen.findByRole("textbox", { name: "messageNotes.comment" }), "改掉");
	await user.click(screen.getByRole("button", { name: "messageNotes.send" }));
	expect(store.get(messageNotesAtom)).toMatchObject([{ comment: "改掉" }]);
	expect(store.get(submitInputRequestAtom)).toBe(1);
});

it("批注小窗没有遮罩，拖动标题栏后停在新位置", async () => {
	const user = userEvent.setup();
	await mount();
	await dragSelect(FIRST, 0, 2);
	await user.click(screen.getByRole("button", { name: "messageNotes.addTitle" }));
	const dialog = await screen.findByRole("dialog", { name: "messageNotes.addTitle" });
	expect(dialog.getAttribute("aria-modal")).toBeNull();
	const handle = dialog.querySelector("header") as HTMLElement;
	const before = dialog.style.translate;
	fireEvent.pointerDown(handle, { button: 0, clientX: 20, clientY: 20 });
	fireEvent.pointerMove(handle, { clientX: 220, clientY: 170 });
	const after = dialog.style.translate;
	expect(after).not.toBe(before);
	fireEvent.pointerUp(handle);
	fireEvent.pointerMove(handle, { clientX: 400, clientY: 400 });
	expect(dialog.style.translate).toBe(after);
});

it("加一条批注不会重建其它消息的内容，正文变化后仍能找回原文", async () => {
	const user = userEvent.setup();
	const store = await mount();
	const untouched = screen.getByText(SECOND);
	await annotate(user, FIRST, 2, 4, "");
	expect(screen.getByText(SECOND)).toBe(untouched);
	const [note] = store.get(messageNotesAtom);
	await act(async () => store.set(chatMessagesAtom, [reply("reply-1", `补充：${FIRST}`), reply("reply-2", SECOND)]));
	await waitFor(() => expect(getNoteRange(note.id)?.toString()).toBe("保证"));
	expect(screen.getByRole("button", { name: "messageNotes.marker 1" })).toBeTruthy();
});

it("所在消息不在页面上时，从列表回到原文先滚到那条消息", async () => {
	const user = userEvent.setup();
	const store = await mount();
	await annotate(user, FIRST, 0, 2, "看这里");
	await act(async () =>
		store.set(messageNotesAtom, (notes) =>
			notes.map((note) => ({ ...note, entryId: "reply-2", anchor: { start: 0, text: "已折叠的内容" } })),
		),
	);
	await user.click(screen.getByRole("button", { name: "messageNotes.count 1" }));
	// 消息列表读到目标后会立即清空，所以记录经过的值。
	const targets: unknown[] = [];
	store.sub(pendingScrollToEntryAtom, () => targets.push(store.get(pendingScrollToEntryAtom)));
	await user.click(await screen.findByTitle("messageNotes.locate"));
	expect(targets).toContainEqual({ entryId: "reply-2" });
});
