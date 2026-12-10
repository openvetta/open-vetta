// @vitest-environment jsdom

import { ATTACHMENT_ONLY_PROMPT_TEXT, createConversationUserMessage } from "@shared/conversation";
import { i18n, initI18n } from "@shared/i18n";
import { QueueCard } from "@shared/components/QueueCard";
import {
	activeInputDraftKeyAtom,
	activeSessionAtom,
	appshotAttachmentAtom,
	attachedImagesAtom,
	browserCapturesAtom,
	confirmDialogAtom,
	conversationFeedAtom,
	focusInputRequestAtom,
	inputValueAtom,
	isCompactingAtom,
	mentionedFilesAtom,
	pendingMessageEditAtom,
	sessionInputDraftMapAtom,
} from "@shared/store/atoms";
import { messageQueueBySessionAtom } from "@shared/store/message-queue-atoms";
import { act, fireEvent, render, renderHook, screen, waitFor } from "@testing-library/react";
import type { RuntimeRecalledQueuedMessage } from "@vetta/runtime-core";
import { createStore, Provider } from "jotai";
import type { ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { buildBrowserCaptureContext } from "../../../../shared/browser-capture";
import { dispatchConversationFeed } from "../services/conversation-feed-store";
import { useQueueCardModel } from "./useQueueCardModel";

initI18n();
void i18n.changeLanguage("zh");

function stubVettaSession(overrides: Partial<Record<string, unknown>> = {}) {
	const session = {
		removeQueuedMessage: vi.fn(async () => true),
		recallQueuedMessage: vi.fn(async (): Promise<RuntimeRecalledQueuedMessage | null> => null),
		reorderQueuedMessages: vi.fn(async () => undefined),
		resumeQueue: vi.fn(async () => undefined),
		...overrides,
	};
	(window as unknown as { vetta?: { session: Record<string, unknown> } }).vetta = { session };
	return session;
}

const sampleCapture = {
	version: 1 as const,
	id: "cap-1",
	imagePath: "/cache/cap-1.png",
	url: "https://example.test/",
	title: "Example",
	mode: "region" as const,
	width: 100,
	height: 80,
	viewport: { width: 800, height: 600 },
	rect: { x: 10, y: 10, width: 100, height: 80 },
	note: "检查按钮",
};

const sampleAppshot = {
	id: "appshot-1",
	appName: "Safari",
	windowTitle: "Docs",
	documentPath: null,
	imagePath: "/tmp/app.png",
	iconPath: null,
	textPath: null,
	capturedAt: 1,
};

afterEach(() => {
	vi.restoreAllMocks();
});

describe("useQueueCardModel compaction barrier", () => {
	it("只允许压缩屏障前的消息立即发送，并在压缩执行中禁用所有立即发送入口", () => {
		const store = createStore();
		store.set(
			messageQueueBySessionAtom,
			new Map([
				[
					"session-1",
					[
						{ id: "before", behavior: "followUp", kind: "message", displayText: "before" },
						{
							id: "compact",
							behavior: "followUp",
							kind: "context_compaction",
							displayText: "context.compact",
						},
						{ id: "after", behavior: "followUp", kind: "message", displayText: "after" },
					],
				],
			]),
		);
		store.set(isCompactingAtom, false);
		const wrapper = ({ children }: { children: ReactNode }) => <Provider store={store}>{children}</Provider>;
		const { result } = renderHook(() => useQueueCardModel("session-1"), { wrapper });

		expect(result.current.items.map((item) => [item.id, item.canSendNow])).toEqual([
			["before", true],
			["compact", false],
			["after", false],
		]);

		act(() => store.set(isCompactingAtom, true));
		expect(result.current.items.find((item) => item.id === "before")?.canSendNow).toBe(false);
	});
});

describe("QueueCard 立即发送与撤回修改用户流程", () => {
	it("空输入框下点击撤回修改：原子移出队列、还原同会话富快照到输入框并触发聚焦", async () => {
		const store = createStore();
		store.set(
			messageQueueBySessionAtom,
			new Map([
				[
					"session-1",
					[{ id: "q-1", behavior: "followUp", kind: "message", displayText: "帮我看下这个文件" }],
				],
			]),
		);
		store.set(pendingMessageEditAtom, { entryId: "old-entry", mode: "replace" });
		dispatchConversationFeed({ type: "feed.bound", runtimeId: "session-1" }, store);
		dispatchConversationFeed(
			{
				type: "user.queued",
				runtimeId: "session-1",
				message: createConversationUserMessage({
					id: "msg-queued-1",
					deliveryPhase: "pending",
					text: "帮我看下这个文件",
					inputSegments: [
						{ kind: "file", path: "/repo/app.ts", isDirectory: false },
						{ kind: "text", text: " 帮我看下这个文件" },
					],
					timestamp: 1,
					attachments: [{ kind: "file", path: "/repo/app.ts" }],
					browserCaptures: [sampleCapture],
					appshot: sampleAppshot,
				}),
			},
			store,
		);
		const recalledCalls: Array<[string, string]> = [];
		stubVettaSession({
			recallQueuedMessage: async (sessionId: string, itemId: string) => {
				recalledCalls.push([sessionId, itemId]);
				return {
					id: itemId,
					text: "帮我看下这个文件",
					messageId: "msg-queued-1",
				};
			},
		});
		const sentNowIds: string[] = [];

		render(
			<Provider store={store}>
				<QueueCard runtimeId="session-1" onSendNow={(id) => sentNowIds.push(id)} />
			</Provider>,
		);

		fireEvent.click(screen.getByRole("button", { name: "立即发送" }));
		expect(sentNowIds).toEqual(["q-1"]);

		fireEvent.click(screen.getByRole("button", { name: "撤回修改" }));

		await waitFor(() => expect(recalledCalls).toEqual([["session-1", "q-1"]]));
		expect(store.get(messageQueueBySessionAtom).get("session-1")).toBeUndefined();
		expect(store.get(conversationFeedAtom).queuedUsers).toEqual([]);
		expect(store.get(pendingMessageEditAtom)).toBeNull();
		expect(store.get(inputValueAtom)).toContain("/repo/app.ts");
		expect(store.get(inputValueAtom)).toContain("帮我看下这个文件");
		expect(store.get(mentionedFilesAtom)).toEqual([
			{ path: "/repo/app.ts", name: "app.ts", isDirectory: false },
		]);
		expect(store.get(browserCapturesAtom)).toEqual([sampleCapture]);
		expect(store.get(appshotAttachmentAtom)).toEqual(sampleAppshot);
		expect(store.get(focusInputRequestAtom)).toBe(1);
	});

	it("重启恢复后无前端快照时，仍凭主进程返回内容还原纯截图与附件且不暴露占位正文", async () => {
		const store = createStore();
		store.set(
			messageQueueBySessionAtom,
			new Map([
				[
					"session-1",
					[{ id: "q-restored", behavior: "followUp", kind: "message", displayText: ATTACHMENT_ONLY_PROMPT_TEXT }],
				],
			]),
		);
		stubVettaSession({
			recallQueuedMessage: vi.fn(async () => ({
				id: "q-restored",
				text: ATTACHMENT_ONLY_PROMPT_TEXT,
				messageId: "msg-restored",
				promptRef: { kind: "skill", name: "audit" },
				attachments: [
					{ kind: "image", path: sampleCapture.imagePath },
					{ kind: "file", path: "/repo/notes.md" },
				],
				images: [{ type: "image", data: "Y2FwdHVyZQ==", mimeType: "image/png" }],
				context: [buildBrowserCaptureContext([sampleCapture], "msg-restored")],
			})),
		});

		render(
			<Provider store={store}>
				<QueueCard runtimeId="session-1" onSendNow={vi.fn()} />
			</Provider>,
		);

		fireEvent.click(screen.getByRole("button", { name: "撤回修改" }));

		await waitFor(() => expect(store.get(browserCapturesAtom)).toEqual([sampleCapture]));
		expect(store.get(inputValueAtom)).not.toContain(ATTACHMENT_ONLY_PROMPT_TEXT);
		expect(store.get(inputValueAtom)).toContain("@skill:audit");
		expect(store.get(inputValueAtom)).toContain("/repo/notes.md");
		// 随 browserCaptures 携带的截图副本不应重复塞进 attachedImagesAtom。
		expect(store.get(attachedImagesAtom)).toEqual([]);
		expect(store.get(mentionedFilesAtom)).toEqual([
			{ path: "/repo/notes.md", name: "notes.md", isDirectory: false },
		]);
	});

	it("输入框已有草稿时先弹覆盖确认，取消不动队列与草稿，确认后才撤回并替换", async () => {
		const store = createStore();
		store.set(inputValueAtom, "正在写的新草稿");
		store.set(
			messageQueueBySessionAtom,
			new Map([["session-1", [{ id: "q-1", behavior: "followUp", kind: "message", displayText: "排队旧消息" }]]]),
		);
		const recalledCalls: Array<[string, string]> = [];
		stubVettaSession({
			recallQueuedMessage: async (sessionId: string, itemId: string) => {
				recalledCalls.push([sessionId, itemId]);
				return { id: itemId, text: "排队旧消息" };
			},
		});

		render(
			<Provider store={store}>
				<QueueCard runtimeId="session-1" onSendNow={vi.fn()} />
			</Provider>,
		);

		fireEvent.click(screen.getByRole("button", { name: "撤回修改" }));

		const dialog = store.get(confirmDialogAtom);
		expect(dialog).not.toBeNull();
		expect(recalledCalls).toEqual([]);
		expect(store.get(inputValueAtom)).toBe("正在写的新草稿");
		expect(store.get(messageQueueBySessionAtom).get("session-1")).toHaveLength(1);

		// 模拟用户点确认。
		await act(async () => {
			dialog?.onConfirm(false);
		});

		await waitFor(() => expect(store.get(inputValueAtom)).toBe("排队旧消息"));
		expect(recalledCalls).toEqual([["session-1", "q-1"]]);
		expect(store.get(messageQueueBySessionAtom).get("session-1")).toBeUndefined();
	});

	it("撤回竞态（返回 null 不污染输入框；切走会话时保留到原会话草稿而不污染新会话）", async () => {
		const store = createStore();
		store.set(
			messageQueueBySessionAtom,
			new Map([["session-1", [{ id: "q-gone", behavior: "followUp", kind: "message", displayText: "已消费" }]]]),
		);
		stubVettaSession({
			recallQueuedMessage: vi.fn(async () => null),
		});

		render(
			<Provider store={store}>
				<QueueCard runtimeId="session-1" onSendNow={vi.fn()} />
			</Provider>,
		);

		fireEvent.click(screen.getByRole("button", { name: "撤回修改" }));
		await act(async () => {
			await Promise.resolve();
		});

		expect(store.get(inputValueAtom)).toBe("");
		expect(store.get(focusInputRequestAtom)).toBe(0);

		// 切换会话后不污染新会话输入框，但把撤回内容（含无路径 token 的内联附图）保存到原会话草稿桶。
		let resolveRecall: ((value: RuntimeRecalledQueuedMessage | null) => void) | undefined;
		stubVettaSession({
			recallQueuedMessage: vi.fn(
				() =>
					new Promise<RuntimeRecalledQueuedMessage | null>((resolve) => {
						resolveRecall = resolve;
					}),
			),
		});
		store.set(activeSessionAtom, {
			runtimeId: "session-1",
			cwd: "/repo",
			sessionPath: "/repo/s1.jsonl",
		});
		store.set(activeInputDraftKeyAtom, "/repo/s1.jsonl");
		fireEvent.click(screen.getByRole("button", { name: "撤回修改" }));
		store.set(activeSessionAtom, {
			runtimeId: "session-2",
			cwd: "/repo",
			sessionPath: "/repo/s2.jsonl",
		});
		store.set(activeInputDraftKeyAtom, "/repo/s2.jsonl");
		store.set(inputValueAtom, "会话二草稿");
		await act(async () => {
			resolveRecall?.({
				id: "q-gone",
				text: ATTACHMENT_ONLY_PROMPT_TEXT,
				images: [{ type: "image", data: "aW5saW5l", mimeType: "image/png" }],
			});
		});

		expect(store.get(inputValueAtom)).toBe("会话二草稿");
		expect(store.get(attachedImagesAtom)).toEqual([]);
		expect(store.get(sessionInputDraftMapAtom)["/repo/s1.jsonl"]).toMatchObject({
			text: "",
			attachedImages: [{ data: "aW5saW5l", mimeType: "image/png", name: "image-1" }],
		});
	});

	it("撤回 IPC 飞行期间切到新建会话页（activeSessionAtom 为 null）时，存入原会话草稿而不污染新会话", async () => {
		const store = createStore();
		store.set(activeSessionAtom, {
			runtimeId: "session-1",
			cwd: "/repo",
			sessionPath: "/repo/s1.jsonl",
		});
		store.set(activeInputDraftKeyAtom, "/repo/s1.jsonl");
		store.set(
			messageQueueBySessionAtom,
			new Map([["session-1", [{ id: "q-new-page", behavior: "followUp", kind: "message", displayText: "原会话消息" }]]]),
		);
		let resolveRecall: ((value: RuntimeRecalledQueuedMessage | null) => void) | undefined;
		stubVettaSession({
			recallQueuedMessage: () =>
				new Promise<RuntimeRecalledQueuedMessage | null>((resolve) => {
					resolveRecall = resolve;
				}),
		});

		render(
			<Provider store={store}>
				<QueueCard runtimeId="session-1" onSendNow={vi.fn()} />
			</Provider>,
		);

		fireEvent.click(screen.getByRole("button", { name: "撤回修改" }));
		// 模拟进入新建会话页：activeSession 置 null，draftKey 切为 new:/repo。
		store.set(activeSessionAtom, null);
		store.set(activeInputDraftKeyAtom, "new:/repo");
		await act(async () => {
			resolveRecall?.({ id: "q-new-page", text: "原会话消息" });
		});

		expect(store.get(inputValueAtom)).toBe("");
		expect(store.get(sessionInputDraftMapAtom)["/repo/s1.jsonl"]).toMatchObject({
			text: "原会话消息",
		});
	});

	it("撤回 IPC 飞行期间用户在输入框新敲了内容时，不直接覆盖；取消后保留新草稿且原消息可从抽屉继续恢复或删除", async () => {
		const store = createStore();
		store.set(
			messageQueueBySessionAtom,
			new Map([["session-1", [{ id: "q-typing", behavior: "followUp", kind: "message", displayText: "旧排队消息" }]]]),
		);
		let resolveRecall: ((value: RuntimeRecalledQueuedMessage | null) => void) | undefined;
		const removedIds: string[] = [];
		stubVettaSession({
			removeQueuedMessage: async (_sessionId: string, itemId: string) => {
				removedIds.push(itemId);
				return true;
			},
			recallQueuedMessage: () =>
				new Promise<RuntimeRecalledQueuedMessage | null>((resolve) => {
					resolveRecall = resolve;
				}),
		});

		render(
			<Provider store={store}>
				<QueueCard runtimeId="session-1" onSendNow={vi.fn()} />
			</Provider>,
		);

		fireEvent.click(screen.getByRole("button", { name: "撤回修改" }));
		// 模拟用户在 IPC 返回前已经开始输入新内容。
		store.set(inputValueAtom, "刚刚打的新字");
		await act(async () => {
			resolveRecall?.({ id: "q-typing", text: "旧排队消息" });
		});

		// 不应静默覆盖新字，而是弹出覆盖确认框。
		expect(store.get(inputValueAtom)).toBe("刚刚打的新字");
		const dialog = store.get(confirmDialogAtom);
		expect(dialog).not.toBeNull();
		expect(dialog?.onCancel).toBeTypeOf("function");

		// 取消/Esc：保留新输入草稿，已撤回消息暂存在抽屉中仍可恢复（无立即发送按钮），不会丢失。
		act(() => {
			dialog?.onCancel?.();
			store.set(confirmDialogAtom, null);
		});
		expect(store.get(inputValueAtom)).toBe("刚刚打的新字");
		expect(screen.getByText("旧排队消息")).toBeTruthy();
		expect(screen.queryByRole("button", { name: "立即发送" })).toBeNull();

		// 清空输入框后再次点击撤回修改，无需再走 IPC 即可恢复原消息。
		act(() => {
			store.set(inputValueAtom, "");
		});
		fireEvent.click(screen.getByRole("button", { name: "撤回修改" }));
		expect(store.get(inputValueAtom)).toBe("旧排队消息");
		expect(screen.queryByText("旧排队消息")).toBeNull();

		// 再验证一次：再次取消后点击删除，只清理暂存条目而不调用 removeQueuedMessage IPC。
		act(() => {
			store.set(
				messageQueueBySessionAtom,
				new Map([
					["session-1", [{ id: "q-typing-2", behavior: "followUp", kind: "message", displayText: "第二条旧消息" }]],
				]),
			);
			store.set(inputValueAtom, "");
		});
		fireEvent.click(screen.getByRole("button", { name: "撤回修改" }));
		store.set(inputValueAtom, "又打了字");
		await act(async () => {
			resolveRecall?.({ id: "q-typing-2", text: "第二条旧消息" });
		});
		act(() => {
			store.get(confirmDialogAtom)?.onCancel?.();
			store.set(confirmDialogAtom, null);
		});
		fireEvent.click(screen.getByRole("button", { name: "删除" }));
		expect(screen.queryByText("第二条旧消息")).toBeNull();
		expect(removedIds).toEqual([]);
	});

	it("覆写确认弹窗点击确认时恢复原消息，且在弹框期间切走会话也能保存到原会话草稿", async () => {
		const store = createStore();
		store.set(activeSessionAtom, {
			runtimeId: "session-1",
			cwd: "/repo",
			sessionPath: "/repo/s1.jsonl",
		});
		store.set(activeInputDraftKeyAtom, "/repo/s1.jsonl");
		store.set(
			messageQueueBySessionAtom,
			new Map([["session-1", [{ id: "q-confirm", behavior: "followUp", kind: "message", displayText: "确认覆盖消息" }]]]),
		);
		let resolveRecall: ((value: RuntimeRecalledQueuedMessage | null) => void) | undefined;
		stubVettaSession({
			recallQueuedMessage: () =>
				new Promise<RuntimeRecalledQueuedMessage | null>((resolve) => {
					resolveRecall = resolve;
				}),
		});

		render(
			<Provider store={store}>
				<QueueCard runtimeId="session-1" onSendNow={vi.fn()} />
			</Provider>,
		);

		fireEvent.click(screen.getByRole("button", { name: "撤回修改" }));
		store.set(inputValueAtom, "刚刚打的新字");
		await act(async () => {
			resolveRecall?.({ id: "q-confirm", text: "确认覆盖消息" });
		});

		const dialog = store.get(confirmDialogAtom);
		expect(dialog).not.toBeNull();
		await act(async () => {
			dialog?.onConfirm(false);
			store.set(confirmDialogAtom, null);
		});
		expect(store.get(inputValueAtom)).toBe("确认覆盖消息");

		// 若在弹框等待期间切到了新建会话页，点确认应写入原会话草稿而不污染新会话。
		act(() => {
			store.set(
				messageQueueBySessionAtom,
				new Map([
					["session-1", [{ id: "q-confirm-nav", behavior: "followUp", kind: "message", displayText: "原会话待确认消息" }]],
				]),
			);
			store.set(inputValueAtom, "");
		});
		fireEvent.click(screen.getByRole("button", { name: "撤回修改" }));
		store.set(inputValueAtom, "新输入内容");
		await act(async () => {
			resolveRecall?.({ id: "q-confirm-nav", text: "原会话待确认消息" });
		});
		const navDialog = store.get(confirmDialogAtom);
		expect(navDialog).not.toBeNull();
		store.set(activeSessionAtom, null);
		store.set(activeInputDraftKeyAtom, "new:/repo");
		store.set(inputValueAtom, "");
		await act(async () => {
			navDialog?.onConfirm(false);
			store.set(confirmDialogAtom, null);
		});
		expect(store.get(inputValueAtom)).toBe("");
		expect(store.get(sessionInputDraftMapAtom)["/repo/s1.jsonl"]).toMatchObject({
			text: "原会话待确认消息",
		});
	});

	it("连续点击两条不同消息的撤回修改时，单飞保护避免第二条并发覆盖第一条", async () => {
		const store = createStore();
		store.set(
			messageQueueBySessionAtom,
			new Map([
				[
					"session-1",
					[
						{ id: "q-1", behavior: "followUp", kind: "message", displayText: "第一条" },
						{ id: "q-2", behavior: "followUp", kind: "message", displayText: "第二条" },
					],
				],
			]),
		);
		const requestedIds: string[] = [];
		let resolveFirst: ((value: RuntimeRecalledQueuedMessage | null) => void) | undefined;
		stubVettaSession({
			recallQueuedMessage: (_sessionId: string, itemId: string) => {
				requestedIds.push(itemId);
				return new Promise<RuntimeRecalledQueuedMessage | null>((resolve) => {
					if (itemId === "q-1") resolveFirst = resolve;
					else resolve({ id: itemId, text: "第二条" });
				});
			},
		});

		render(
			<Provider store={store}>
				<QueueCard runtimeId="session-1" onSendNow={vi.fn()} />
			</Provider>,
		);

		const editButtons = screen.getAllByRole("button", { name: "撤回修改" });
		fireEvent.click(editButtons[0]);
		fireEvent.click(editButtons[1]);

		expect(requestedIds).toEqual(["q-1"]);
		await act(async () => {
			resolveFirst?.({ id: "q-1", text: "第一条" });
		});

		expect(store.get(inputValueAtom)).toBe("第一条");
		expect(store.get(messageQueueBySessionAtom).get("session-1")?.map((item) => item.id)).toEqual(["q-2"]);
	});
});
