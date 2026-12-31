// @vitest-environment jsdom
import { act, renderHook } from "@testing-library/react";
import { getDefaultStore } from "jotai";
import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * 发送链路级联提交的合同：ChatView 把 actions/header memo 成 header slot 元素写进
 * 全局 pageHeader atom。发送/流式期间消息数组高频换引用，若 actions/header 跟着换
 * 引用，每条消息都会多一轮 RootLayout header 提交；activeSession 的无关字段（token
 * 计数等）变动也不得触发重算。
 */

// t 固定为稳定引用，与真实 react-i18next 行为一致（同一 i18n 实例下 t 身份稳定）。
vi.mock("react-i18next", () => {
	const t = (key: string) => key;
	return { useTranslation: () => ({ t, i18n: { language: "zh" } }) };
});

const { useChatViewModel } = await import("./useChatViewModel.js");
const atoms = await import("@shared/store/atoms");
const standalone = await import("@shared/store/standalone-activity-atoms");
const { useSessionTabTitle } = await import("@shared/hooks/useRemoteSessionHost");

function stubVettaWindow(): void {
	Object.defineProperty(window, "vetta", {
		configurable: true,
		value: {
			ssh: {
				listHosts: async () => [{ id: "host-1", label: "ubuntu", target: "root@10.0.0.2" }],
				onHostsChanged: () => () => {},
			},
			terminal: { capabilities: async () => ({ localPty: true }) },
			window: {
				isAlwaysOnTop: async () => false,
				toggleAlwaysOnTop: async () => true,
			},
		},
	});
}

function makeActiveSession(extra: Record<string, unknown> = {}) {
	return {
		runtimeId: "rt-1",
		sessionPath: "/sessions/a.jsonl",
		cwd: "/repo/a",
		...extra,
	} as unknown as ReturnType<typeof getDefaultStore>["get"] extends never ? never : never;
}

describe("useChatViewModel 引用稳定性", () => {
	beforeEach(() => {
		stubVettaWindow();
		const store = getDefaultStore();
		store.set(atoms.chatMessagesAtom, [
			{ id: "m1", role: "user", blocks: [{ type: "text", text: "hi" }] },
		] as never);
		store.set(atoms.activeSessionAtom, makeActiveSession() as never);
		store.set(atoms.pendingSessionOpenAtom, null);
		store.set(atoms.pendingSessionCreationAtom, null);
		store.set(atoms.pendingSessionSendAtom, null);
		store.set(atoms.promptAttachmentAtom, null);
	});

	it("创建完成后移除创建标签，但保留首条请求的忙碌状态", async () => {
		const store = getDefaultStore();
		store.set(atoms.pendingSessionCreationAtom, { cwd: "/repo/a", interactionId: "send-1" });
		store.set(atoms.pendingSessionSendAtom, { messageId: "message-1", interactionId: "send-1" });
		const { result } = renderHook(() => useChatViewModel());
		expect(result.current.model.pendingLabel).toBe("messageList.assistantMessage.creatingSession");
		expect(result.current.model.isStreaming).toBe(true);
		await act(async () => store.set(atoms.pendingSessionCreationAtom, null));
		expect(result.current.model.pendingLabel).toBeUndefined();
		expect(result.current.model.isStreaming).toBe(true);
	});

	it("追加消息（非空→非空）不触发 useChatViewModel 重渲染且不改变 actions / header 引用", () => {
		let renders = 0;
		const { result } = renderHook(() => {
			renders += 1;
			return useChatViewModel();
		});
		const firstActions = result.current.actions;
		const firstHeader = result.current.model.header;
		const rendersBeforeAppend = renders;

		act(() => {
			const store = getDefaultStore();
			const prev = store.get(atoms.chatMessagesAtom);
			store.set(atoms.chatMessagesAtom, [
				...prev,
				{ id: "m2", role: "user", blocks: [{ type: "text", text: "again" }] },
			] as never);
		});

		expect(renders).toBe(rendersBeforeAppend);
		expect(result.current.actions).toBe(firstActions);
		expect(result.current.model.header).toBe(firstHeader);
	});

	it("activeSession 无关字段变动不改变 header 引用与 sessionId", () => {
		const { result, rerender } = renderHook(() => useChatViewModel());
		const firstHeader = result.current.model.header;

		act(() => {
			getDefaultStore().set(
				atoms.activeSessionAtom,
				makeActiveSession({ contextUsage: { used: 1234 } }) as never,
			);
		});
		rerender();

		expect(result.current.model.header).toBe(firstHeader);
		expect(result.current.model.sessionId).toBe("/sessions/a.jsonl");
	});

	it("空列表→有消息才更新 header（导出按钮可用性翻转）", () => {
		act(() => {
			getDefaultStore().set(atoms.chatMessagesAtom, [] as never);
		});
		const { result, rerender } = renderHook(() => useChatViewModel());
		expect(result.current.model.header.exportDisabled).toBe(true);

		act(() => {
			getDefaultStore().set(atoms.chatMessagesAtom, [
				{ id: "m1", role: "user", blocks: [{ type: "text", text: "hi" }] },
			] as never);
		});
		rerender();
		expect(result.current.model.header.exportDisabled).toBe(false);
	});

	it("打开已有会话时用目标路径稳定列表身份，并进入历史预览模式", () => {
		const { result, rerender } = renderHook(() => useChatViewModel());

		act(() => {
			getDefaultStore().set(atoms.pendingSessionOpenAtom, {
				cwd: "/repo/b",
				sessionPath: "/sessions/b.jsonl",
				interactionId: "open-b",
			});
			getDefaultStore().set(atoms.activeSessionAtom, null);
		});
		rerender();

		expect(result.current.model.sessionId).toBe("/sessions/b.jsonl");
	});

	it("新建会话首条消息落地与同工作区切换会话时保留 sticky 附件、清理 once 附件，跨工作区则全部清理", () => {
		const store = getDefaultStore();
		const stickyAttachment = {
			id: "vetta-ui-design:canvas-selection",
			label: "button · 登录页",
			lifecycle: "sticky" as const,
			ownerPluginId: "vetta-ui-design",
		};
		const onceAttachment = {
			id: "vetta-ui-design:style:swiss",
			label: "Swiss",
			lifecycle: "once" as const,
			ownerPluginId: "vetta-ui-design",
		};

		// 1) 新建会话首条消息落地（sessionPath: null -> /sessions/new.jsonl）保留 sticky
		store.set(atoms.activeSessionAtom, makeActiveSession({ sessionPath: null, cwd: "/repo/a" }) as never);
		store.set(atoms.promptAttachmentAtom, stickyAttachment);
		const { rerender } = renderHook(() => useChatViewModel());

		act(() => {
			store.set(atoms.activeSessionAtom, makeActiveSession({ sessionPath: "/sessions/new.jsonl", cwd: "/repo/a" }) as never);
		});
		rerender();
		expect(store.get(atoms.promptAttachmentAtom)).toEqual(stickyAttachment);

		// 2) 同工作区切换会话：sticky 保留
		act(() => {
			store.set(atoms.activeSessionAtom, makeActiveSession({ sessionPath: "/sessions/a2.jsonl", cwd: "/repo/a" }) as never);
		});
		rerender();
		expect(store.get(atoms.promptAttachmentAtom)).toEqual(stickyAttachment);

		// 3) 同工作区切换会话：once 清理
		act(() => {
			store.set(atoms.promptAttachmentAtom, onceAttachment);
		});
		act(() => {
			store.set(atoms.activeSessionAtom, makeActiveSession({ sessionPath: "/sessions/a3.jsonl", cwd: "/repo/a" }) as never);
		});
		rerender();
		expect(store.get(atoms.promptAttachmentAtom)).toBeNull();

		// 4) 切到不同工作区会话：sticky 也会被清理，防止串项目
		act(() => {
			store.set(atoms.promptAttachmentAtom, stickyAttachment);
		});
		act(() => {
			store.set(atoms.activeSessionAtom, makeActiveSession({ sessionPath: "/sessions/b.jsonl", cwd: "/repo/b" }) as never);
		});
		rerender();
		expect(store.get(atoms.promptAttachmentAtom)).toBeNull();
	});
});

describe("远程会话的主机提示", () => {
	it("分屏时标题旁有主机徽标；独立模式收起徽标，主机写进标签的悬停提示", async () => {
		stubVettaWindow();
		const store = getDefaultStore();
		const cwd = "ssh://host-1/srv/app";
		store.set(atoms.activeSessionAtom, makeActiveSession({ cwd }) as never);
		store.set(standalone.standaloneActivityHostAtom, {
			scope: "/sessions/a.jsonl",
			workspaceId: cwd,
			tabs: [],
			offBar: [],
		});
		const { result } = renderHook(() => {
			useChatViewModel();
			return useSessionTabTitle("My session", cwd);
		});
		await vi.waitFor(() =>
			expect(store.get(atoms.pageHeaderTitleBadgeAtom)).toMatchObject({
				props: { label: "ubuntu", title: "ubuntu (root@10.0.0.2):/srv/app" },
			}),
		);
		expect(result.current).toBe("My session\nubuntu (root@10.0.0.2):/srv/app");

		act(() =>
			store.set(
				standalone.standaloneActivityByScopeAtom,
				new Map([["/sessions/a.jsonl", { enabled: true, keys: [], active: null }]]),
			),
		);
		expect(store.get(atoms.pageHeaderTitleBadgeAtom)).toBeNull();
	});
});
