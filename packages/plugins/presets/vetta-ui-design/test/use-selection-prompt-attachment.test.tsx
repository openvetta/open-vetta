/**
 * 画布选中态与左侧会话输入框附件同步的行为测试。
 *
 * 使用带真实状态的内存宿主替身模拟 `promptAttachment` 与 `conversation.on`，验证
 * 用户从选中画框/元素 → 切换选中 → 取消选中/点输入框关闭按钮 → 切 Tab/换工作区的完整链路。
 */
import type { ConversationEvent, PluginPromptAttachment } from "@vetta-org/plugin-sdk";
import { act, useSyncExternalStore } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

interface FakeHostState {
	attachment: PluginPromptAttachment | null;
	attachmentListeners: Set<() => void>;
	conversationListeners: Set<(event: ConversationEvent) => void>;
	setPromptAttachmentCalls: Array<PluginPromptAttachment | null>;
}

const fakeHost: FakeHostState = {
	attachment: null,
	attachmentListeners: new Set(),
	conversationListeners: new Set(),
	setPromptAttachmentCalls: [],
};

function setHostAttachment(next: PluginPromptAttachment | null): void {
	fakeHost.attachment = next;
	for (const listener of fakeHost.attachmentListeners) listener();
}

function emitConversation(cwd: string | null, id = "sess-1"): void {
	const event: ConversationEvent = {
		type: "conversation-changed",
		conversation: { id, cwd, isStreaming: false },
	};
	for (const listener of fakeHost.conversationListeners) listener(event);
}

vi.mock("@vetta-org/plugin-sdk", async (importOriginal) => {
	const actual = await importOriginal<typeof import("@vetta-org/plugin-sdk")>();
	return {
		...actual,
		useTranslation: () => ({
			t: (key: string, params?: Record<string, string | number>) => {
				if (key === "canvas.attach.element") return `${params?.tag} · ${params?.name}`;
				if (key === "canvas.attach.frames") return `${params?.count} 个画框`;
				return key;
			},
		}),
		usePromptAttachment: () =>
			useSyncExternalStore(
				(onStoreChange) => {
					fakeHost.attachmentListeners.add(onStoreChange);
					return () => fakeHost.attachmentListeners.delete(onStoreChange);
				},
				() => fakeHost.attachment,
			),
	};
});

vi.mock("../src/plugin-context", () => ({
	getPluginCtx: () => ({
		ui: {
			setPromptAttachment: (next: PluginPromptAttachment | null) => {
				fakeHost.setPromptAttachmentCalls.push(next);
				setHostAttachment(next);
			},
		},
		conversation: {
			on: (listener: (event: ConversationEvent) => void) => {
				fakeHost.conversationListeners.add(listener);
				return {
					dispose: () => {
						fakeHost.conversationListeners.delete(listener);
					},
				};
			},
		},
	}),
}));

import type { CanvasSelection } from "../src/canvas/DesignCanvas";
import {
	DESIGN_SELECTION_PROMPT_ATTACHMENT_ID,
	type DesignSelectionPromptPayload,
} from "../src/canvas/selection-prompt-context";
import { useSelectionPromptAttachment } from "../src/canvas/useSelectionPromptAttachment";
import type { DesignSession } from "../src/vetd/design-session";
import type { VetdFrameEntry } from "../src/vetd/manifest-types";

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const session = {
	vetdPath: "/ws/a/app.vetd",
	dirPath: "/ws/a/app.vetd",
} as DesignSession;

const loginFrame: VetdFrameEntry = {
	id: "login",
	title: "登录页",
	file: "frames/login.tsx",
	x: 0,
	y: 0,
	width: 390,
	height: 844,
};

const homeFrame: VetdFrameEntry = {
	id: "home",
	title: "首页",
	file: "frames/home.tsx",
	x: 450,
	y: 0,
	width: 390,
	height: 844,
};

const buttonSelection: CanvasSelection = {
	kind: "dom",
	frameId: "login",
	payload: {
		tag: "button",
		domPath: "body>div>button",
		classes: "rounded-lg bg-primary",
		text: "登录",
		rect: { x: 20, y: 60, width: 120, height: 40 },
		source: "frames/login.tsx:42",
	},
};

const headingSelection: CanvasSelection = {
	kind: "dom",
	frameId: "login",
	payload: {
		tag: "h1",
		domPath: "body>div>h1",
		classes: "text-xl font-semibold",
		text: "欢迎回来",
		rect: { x: 20, y: 12, width: 200, height: 32 },
		source: "frames/login.tsx:18",
	},
};

interface HarnessProps {
	cwd?: string | null;
	selection: CanvasSelection;
	frames: readonly VetdFrameEntry[];
	active?: boolean;
	onClearSelection?: () => void;
}

function Harness({ cwd = "/ws/a", selection, frames, active = true, onClearSelection = () => {} }: HarnessProps) {
	useSelectionPromptAttachment({
		session,
		cwd,
		selection,
		frames,
		active,
		onClearSelection,
	});
	return null;
}

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
	fakeHost.attachment = null;
	fakeHost.attachmentListeners.clear();
	fakeHost.conversationListeners.clear();
	fakeHost.setPromptAttachmentCalls = [];
	container = document.createElement("div");
	document.body.appendChild(container);
	root = createRoot(container);
});

afterEach(() => {
	act(() => root.unmount());
	container.remove();
});

function renderHarness(props: HarnessProps): void {
	act(() => {
		root.render(<Harness {...props} />);
	});
}

function currentPayload(): DesignSelectionPromptPayload | undefined {
	return fakeHost.attachment?.context?.payload as DesignSelectionPromptPayload | undefined;
}

describe("useSelectionPromptAttachment", () => {
	it("随右侧画布选中实时更新 sticky 附件：无选中 → 画框 → 元素 → 换元素 → 清空", () => {
		renderHarness({ selection: null, frames: [] });
		expect(fakeHost.attachment).toBeNull();

		renderHarness({ selection: { kind: "frames", ids: ["login"] }, frames: [loginFrame] });
		expect(fakeHost.attachment?.id).toBe(DESIGN_SELECTION_PROMPT_ATTACHMENT_ID);
		expect(fakeHost.attachment?.lifecycle).toBe("sticky");
		expect(fakeHost.attachment?.labels).toEqual(["登录页"]);
		expect(currentPayload()?.selection.frameIds).toEqual(["login"]);
		expect(currentPayload()?.selection.element).toBeUndefined();

		renderHarness({ selection: buttonSelection, frames: [loginFrame] });
		expect(fakeHost.attachment?.labels).toEqual(["button · 登录页"]);
		expect(currentPayload()?.selection.element).toMatchObject({
			tag: "button",
			source: "frames/login.tsx:42",
			domPath: "body>div>button",
		});

		renderHarness({ selection: headingSelection, frames: [loginFrame] });
		expect(fakeHost.attachment?.labels).toEqual(["h1 · 登录页"]);
		expect(currentPayload()?.selection.element).toMatchObject({
			tag: "h1",
			source: "frames/login.tsx:18",
		});

		renderHarness({ selection: null, frames: [] });
		expect(fakeHost.attachment).toBeNull();
	});

	it("用户在左侧输入框点关闭胶囊时同步清空右侧画布选中，再次选中时重新挂回", () => {
		let canvasSelection: CanvasSelection = buttonSelection;
		let canvasFrames: readonly VetdFrameEntry[] = [loginFrame];
		const clearSelection = (): void => {
			canvasSelection = null;
			canvasFrames = [];
		};
		renderHarness({ selection: canvasSelection, frames: canvasFrames, onClearSelection: clearSelection });
		expect(fakeHost.attachment?.labels).toEqual(["button · 登录页"]);

		// 模拟用户在左侧输入栏点胶囊的关闭按钮，宿主把 promptAttachment 清为 null。
		act(() => setHostAttachment(null));
		expect(canvasSelection).toBeNull();

		// 画布响应 onClearSelection 把选中清掉并重渲染，附件保持清空。
		renderHarness({ selection: canvasSelection, frames: canvasFrames, onClearSelection: clearSelection });
		expect(fakeHost.attachment).toBeNull();

		// 再次选中同一个元素，附件立即恢复。
		canvasSelection = buttonSelection;
		canvasFrames = [loginFrame];
		renderHarness({ selection: canvasSelection, frames: canvasFrames, onClearSelection: clearSelection });
		expect(fakeHost.attachment?.labels).toEqual(["button · 登录页"]);
	});

	it("画布挂起（交互模式/切走 Tab）时撤下附件，切回后按现有选中自动恢复", () => {
		renderHarness({ selection: buttonSelection, frames: [loginFrame], active: true });
		expect(fakeHost.attachment?.labels).toEqual(["button · 登录页"]);

		renderHarness({ selection: buttonSelection, frames: [loginFrame], active: false });
		expect(fakeHost.attachment).toBeNull();

		renderHarness({ selection: buttonSelection, frames: [loginFrame], active: true });
		expect(fakeHost.attachment?.labels).toEqual(["button · 登录页"]);
	});

	it("活跃会话切到其他工作区时撤下附件，切回同工作区后恢复", () => {
		renderHarness({ cwd: "/ws/a", selection: buttonSelection, frames: [loginFrame] });
		act(() => emitConversation("/ws/a", "sess-a"));
		expect(fakeHost.attachment?.labels).toEqual(["button · 登录页"]);

		act(() => emitConversation("/ws/b", "sess-b"));
		expect(fakeHost.attachment).toBeNull();

		act(() => emitConversation("/ws/a", "sess-a2"));
		expect(fakeHost.attachment?.labels).toEqual(["button · 登录页"]);
	});

	it("不覆写或误清其他来源的附件，但在画布主动切换新选中时接管", () => {
		const styleAttachment: PluginPromptAttachment = {
			id: "vetta-ui-design:style:swiss",
			label: "Swiss",
		};
		renderHarness({ selection: { kind: "frames", ids: ["login"] }, frames: [loginFrame] });
		expect(fakeHost.attachment?.id).toBe(DESIGN_SELECTION_PROMPT_ATTACHMENT_ID);

		// 外部（例如风格库或其他插件）写入自己的附件，选中未变时不抢回。
		act(() => setHostAttachment(styleAttachment));
		expect(fakeHost.attachment?.id).toBe("vetta-ui-design:style:swiss");

		// 卸载画布时不得误清风格库附件。
		act(() => root.unmount());
		expect(fakeHost.attachment?.id).toBe("vetta-ui-design:style:swiss");

		// 重新挂载后，若用户新选另一个画框，再接管为画布选中附件。
		root = createRoot(container);
		renderHarness({ selection: { kind: "frames", ids: ["login"] }, frames: [loginFrame] });
		renderHarness({ selection: { kind: "frames", ids: ["home"] }, frames: [homeFrame] });
		expect(fakeHost.attachment?.id).toBe(DESIGN_SELECTION_PROMPT_ATTACHMENT_ID);
		expect(fakeHost.attachment?.labels).toEqual(["首页"]);
	});

	it("选中画框重命名或改尺寸时同步更新附件 payload，画布卸载时清理自身附件", () => {
		renderHarness({ selection: { kind: "frames", ids: ["login"] }, frames: [loginFrame] });
		expect(fakeHost.attachment?.labels).toEqual(["登录页"]);
		expect(currentPayload()?.selection.frames[0]?.width).toBe(390);

		renderHarness({
			selection: { kind: "frames", ids: ["login"] },
			frames: [{ ...loginFrame, title: "账号登录", width: 412 }],
		});
		expect(fakeHost.attachment?.labels).toEqual(["账号登录"]);
		expect(currentPayload()?.selection.frames[0]?.width).toBe(412);

		act(() => root.unmount());
		expect(fakeHost.attachment).toBeNull();
	});
});
