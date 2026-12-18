// @vitest-environment jsdom

import { createConversationAgentMessage } from "@shared/conversation";
import { type InputSegment, segmentsToText } from "@shared/lib/input-tokens";
import { getDefaultStore } from "jotai";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@shared/lib/perf-send", () => ({ perfSendMark: vi.fn() }));

const atoms = await import("@shared/store/atoms");
const {
	cancelStagedPendingSessionSend,
	restoreStagedNewSessionSend,
	restoreStagedPendingSessionSend,
	stageNewSessionSend,
	stagePendingSessionSend,
} = await import("./staged-new-session-send");

const capture = {
	version: 1 as const,
	id: "capture-b",
	imagePath: "C:/cache/capture-b.png",
	url: "https://example.test/",
	title: "Example",
	mode: "region" as const,
	width: 600,
	height: 400,
	viewport: { width: 600, height: 400 },
	rect: { x: 10, y: 20, width: 100, height: 80 },
	note: "newer",
};

describe("staged new-session send", () => {
	beforeEach(() => {
		const store = getDefaultStore();
		store.set(atoms.activeInputDraftKeyAtom, atoms.newSessionInputDraftKey("C:/workspace"));
		store.set(atoms.inputValueAtom, "  inspect this  ");
		store.set(atoms.inputSegmentsAtom, [{ kind: "text", text: "  inspect this  " }]);
		store.set(atoms.attachedImagesAtom, []);
		store.set(atoms.mentionedFilesAtom, [{ path: "C:/workspace/readme.md", name: "readme.md", isDirectory: false }]);
		store.set(atoms.appshotAttachmentAtom, null);
		store.set(atoms.promptAttachmentAtom, null);
		store.set(atoms.selectedModelAtom, "openai/test-model");
		store.set(atoms.chatMessagesAtom, []);
		store.set(atoms.sessionInputDraftMapAtom, {});
	});

	it("renders the first user bubble and clears the composer before a runtime exists", () => {
		const staged = stageNewSessionSend(undefined, "interaction-1");

		expect(staged).not.toBeNull();
		expect(staged?.rawText).toBe("inspect this");
		expect(staged?.optimisticMessage).toMatchObject({
			role: "user",
			text: "inspect this",
			model: { provider: "openai", id: "test-model" },
			attachments: [{ kind: "file", path: "C:/workspace/readme.md" }],
		});
		expect(getDefaultStore().get(atoms.chatMessagesAtom)).toEqual([staged?.optimisticMessage]);
		expect(getDefaultStore().get(atoms.inputValueAtom)).toBe("");
		expect(getDefaultStore().get(atoms.inputSegmentsAtom)).toEqual([]);
	});

	it("发送与乐观气泡保留复制粘贴后的结构化 token 类型", () => {
		const store = getDefaultStore();
		const segments: InputSegment[] = [
			{ kind: "text", text: "检查 " },
			{ kind: "file", path: "C:/workspace/screenshot.png" },
			{ kind: "text", text: "然后调整间距" },
		];
		store.set(atoms.inputValueAtom, segmentsToText(segments));
		store.set(atoms.inputSegmentsAtom, segments);
		store.set(atoms.mentionedFilesAtom, [
			{ path: "C:/workspace/screenshot.png", name: "screenshot.png", isDirectory: false },
		]);

		const staged = stageNewSessionSend(undefined, "interaction-1");

		expect(staged?.inputSegments).toEqual(segments);
		expect(staged?.optimisticMessage).toMatchObject({
			text: "检查 @C:/workspace/screenshot.png 然后调整间距",
			inputSegments: segments,
			attachments: [{ kind: "file", path: "C:/workspace/screenshot.png" }],
		});
	});

	it("restores the captured draft after session creation fails", () => {
		const staged = stageNewSessionSend(undefined, "interaction-1");
		expect(staged).not.toBeNull();
		if (!staged) return;

		restoreStagedNewSessionSend(staged);

		expect(getDefaultStore().get(atoms.chatMessagesAtom)).toEqual([]);
		expect(getDefaultStore().get(atoms.inputValueAtom)).toBe("inspect this");
		expect(getDefaultStore().get(atoms.inputSegmentsAtom)).toEqual([{ kind: "text", text: "inspect this" }]);
		expect(getDefaultStore().get(atoms.mentionedFilesAtom)).toEqual(staged.mentionedFiles);
	});

	it("switching to another draft preserves the unsent new-session message in its original draft", () => {
		const store = getDefaultStore();
		const originalKey = atoms.newSessionInputDraftKey("C:/workspace");
		const staged = stageNewSessionSend(undefined, "interaction-1");
		expect(staged).not.toBeNull();
		if (!staged) return;
		store.set(atoms.activeInputDraftKeyAtom, atoms.newSessionInputDraftKey("C:/other"));
		store.set(atoms.inputValueAtom, "current draft");
		store.set(atoms.inputSegmentsAtom, [{ kind: "text", text: "current draft" }]);

		restoreStagedNewSessionSend(staged);

		expect(atoms.loadSessionInputDraft(originalKey)).toMatchObject({
			text: "inspect this",
			segments: [{ kind: "text", text: "inspect this" }],
		});
		expect(store.get(atoms.inputValueAtom)).toBe("current draft");
		expect(store.get(atoms.chatMessagesAtom)).toEqual([]);
	});

	it("新会话发送失败时保留较新的编辑，丢弃未发出的消息", () => {
		const store = getDefaultStore();
		const staged = stageNewSessionSend(undefined, "interaction-1");
		expect(staged).not.toBeNull();
		if (!staged) return;
		store.set(atoms.inputValueAtom, "newer edits");
		store.set(atoms.inputSegmentsAtom, [{ kind: "text", text: "newer edits" }]);

		restoreStagedNewSessionSend(staged);

		expect(store.get(atoms.inputValueAtom)).toBe("newer edits");
		expect(store.get(atoms.inputSegmentsAtom)).toEqual([{ kind: "text", text: "newer edits" }]);
	});

	it("appends an accepted pending-session send without replacing visible history", () => {
		const store = getDefaultStore();
		const history = createConversationAgentMessage({ id: "assistant-1", text: "ready", blocks: [] });
		store.set(atoms.chatMessagesAtom, [history]);

		const staged = stagePendingSessionSend(undefined, "interaction-1");

		expect(store.get(atoms.chatMessagesAtom)).toEqual([history, staged?.optimisticMessage]);
		expect(store.get(atoms.inputValueAtom)).toBe("");
	});

	it("does not overwrite newer composer input when a deferred send is cancelled", () => {
		const store = getDefaultStore();
		const staged = stagePendingSessionSend(undefined, "interaction-1");
		expect(staged).not.toBeNull();
		if (!staged) return;
		store.set(atoms.inputValueAtom, "newer draft");

		restoreStagedPendingSessionSend(staged);

		expect(store.get(atoms.chatMessagesAtom)).toEqual([]);
		expect(store.get(atoms.inputValueAtom)).toBe("newer draft");
	});

	it("switching away preserves a newer saved capture draft over the failed send", () => {
		const store = getDefaultStore();
		const staged = stagePendingSessionSend(undefined, "interaction-1");
		expect(staged).not.toBeNull();
		if (!staged) return;
		const newerCapture = capture;
		const targetDraftKey = staged.draftKey as string;
		store.set(atoms.activeInputDraftKeyAtom, "another-session");
		atoms.persistSessionInputDraft(targetDraftKey, {
			text: "newer draft",
			segments: [{ kind: "text", text: "newer draft" }],
			appshot: null,
			captures: [newerCapture],
		});

		restoreStagedPendingSessionSend(staged);

		expect(atoms.loadSessionInputDraft(targetDraftKey)).toMatchObject({
			text: "newer draft",
			captures: [newerCapture],
		});
	});

	it("lets message editing cancel a send before Runtime dispatch", () => {
		const staged = stagePendingSessionSend(undefined, "interaction-1");
		expect(staged).not.toBeNull();
		if (!staged) return;

		expect(cancelStagedPendingSessionSend(staged.optimisticMessage.id)).toBe(staged);
		expect(cancelStagedPendingSessionSend(staged.optimisticMessage.id)).toBeNull();
	});

	it("restores the exact accepted input when edit explicitly replaces a newer draft", () => {
		const store = getDefaultStore();
		const staged = stagePendingSessionSend(undefined, "interaction-1");
		expect(staged).not.toBeNull();
		if (!staged) return;
		store.set(atoms.inputValueAtom, "newer draft");

		restoreStagedPendingSessionSend(staged, { overwriteComposer: true });

		expect(store.get(atoms.inputValueAtom)).toBe("inspect this");
		expect(store.get(atoms.mentionedFilesAtom)).toEqual(staged.mentionedFiles);
	});

	it("captures sticky promptAttachment at submit time so later page unmount cleanup cannot drop it", () => {
		const store = getDefaultStore();
		const canvasAttachment = {
			id: "vetta-ui-design:canvas-selection",
			label: "button · 登录页",
			labels: ["button · 登录页"],
			lifecycle: "sticky" as const,
			ownerPluginId: "vetta-ui-design",
			instructions: ["Use the selected canvas element."],
			context: {
				schema: "vetta.ui-design.canvas-selection",
				version: 1,
				payload: {
					selection: {
						frameIds: ["login"],
						element: { tag: "button", source: "frames/login.tsx:42" },
					},
				},
			},
		};
		store.set(atoms.promptAttachmentAtom, canvasAttachment);

		const staged = stageNewSessionSend(undefined, "interaction-sticky");
		// sticky 附件暂存后由插件或页面卸载自行管理，不由 stageNewSessionSend 立即清空。
		expect(store.get(atoms.promptAttachmentAtom)).toEqual(canvasAttachment);

		// 模拟 NewSessionPage 跳转卸载右侧画布，把全局 promptAttachmentAtom 清为 null。
		store.set(atoms.promptAttachmentAtom, null);
		expect(staged?.promptAttachment).toEqual(canvasAttachment);
	});

	it("consumes once promptAttachment on stage and restores it if creation fails", () => {
		const store = getDefaultStore();
		const onceAttachment = {
			id: "vetta-ui-design:style:swiss",
			label: "Swiss",
			lifecycle: "once" as const,
			ownerPluginId: "vetta-ui-design",
			metadata: { designSystemId: "swiss" },
		};
		store.set(atoms.promptAttachmentAtom, onceAttachment);

		const staged = stageNewSessionSend(undefined, "interaction-once");
		expect(staged?.promptAttachment).toEqual(onceAttachment);
		expect(store.get(atoms.promptAttachmentAtom)).toBeNull();

		if (!staged) throw new Error("expected staged input");
		restoreStagedNewSessionSend(staged);
		expect(store.get(atoms.promptAttachmentAtom)).toEqual(onceAttachment);
	});
});
