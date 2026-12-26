// @vitest-environment jsdom

import type { OpenSessionOptions, SessionExecutionMode } from "@shared/store/atoms";
import { act, createElement, useLayoutEffect } from "react";
import { createRoot, type Root } from "react-dom/client";
import { getDefaultStore } from "jotai";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { withSessionAttach } from "../../hooks/session-attach.fixture";

const mocks = vi.hoisted(() => ({
	applyLocalRename: vi.fn(),
	createProject: vi.fn(),
	ensureLocalSession: vi.fn(),
	loadSessions: vi.fn(async () => undefined),
	navigate: vi.fn(async (_target?: unknown) => undefined),
	perfSessionSwitchBegin: vi.fn(() => "00000000-0000-4000-8000-000000000001"),
	perfSessionSwitchComplete: vi.fn(),
	perfSessionSwitchMark: vi.fn(),
}));

vi.mock("@tanstack/react-router", () => ({
	useNavigate: () => mocks.navigate,
	useSearch: () => ({ cwd: "/workspace" }),
}));

vi.mock("@domains/project/hooks/useProjects", () => ({
	useProjectActions: () => ({
		applyLocalRename: mocks.applyLocalRename,
		createProject: mocks.createProject,
		ensureLocalSession: mocks.ensureLocalSession,
		loadSessions: mocks.loadSessions,
	}),
}));

vi.mock("@domains/plugins/runtime/plugin-events", () => ({
	waitForPluginHostReady: async () => undefined,
	waitForPluginHostFirstReady: async () => undefined,
}));

vi.mock("@domains/plugins/runtime/plugin-host-bridge", () => ({
	pluginSendMessageRef: { current: null },
}));

vi.mock("@shared/i18n", () => ({
	i18n: { t: (key: string) => key },
}));

vi.mock("react-i18next", () => ({
	useTranslation: () => ({ t: (key: string) => key }),
}));

vi.mock("@shared/lib/app-monitor-events", () => ({
	BUILTIN_KNOWLEDGE_RETRIEVAL_ACTION_ID: "builtin:knowledge-retrieval",
	recordInputActionsUsed: vi.fn(),
	recordInputContextUsed: vi.fn(),
}));

vi.mock("@shared/lib/perf-session-switch", () => ({
	perfSessionSwitchBegin: mocks.perfSessionSwitchBegin,
	perfSessionSwitchComplete: mocks.perfSessionSwitchComplete,
	perfSessionSwitchMark: mocks.perfSessionSwitchMark,
}));

vi.mock("../../hooks/useSkillList", () => ({
	useSkillList: () => ({ items: [] }),
}));

vi.mock("./project-selector/useNewSessionProjectSelection", () => ({
	useNewSessionProjectSelection: () => ({
		activityPanelCwd: null,
		applyCreatedProject: vi.fn(),
		contextCwd: "/workspace",
		options: [],
		selectPendingProject: vi.fn(),
		selectProject: vi.fn(),
		selection: null,
		takenNames: [],
	}),
}));

vi.mock("./useNewSessionActivityPanel", () => ({
	useNewSessionActivityPanel: () => ({ open: false, toggle: vi.fn() }),
}));

vi.mock("./useNewSessionContextBlock", () => ({
	useNewSessionContextBlock: () => ({ contexts: [], renderContext: () => null }),
}));

vi.mock("./useNewSessionHeroEntry", () => ({
	useNewSessionHeroEntry: () => ({ avatarAutoplay: false, mounted: true }),
}));

vi.mock("./useNewSessionSend", () => ({
	useNewSessionSend: () => ({ send: async () => undefined, startGoal: async () => null }),
}));

vi.mock("./worktree/useNewSessionWorktree", () => ({
	useNewSessionWorktree: () => ({
		choice: { kind: "project" },
		onChange: vi.fn(),
		prepare: async () => undefined,
		progressLabel: null,
		projectCwd: null,
	}),
}));

vi.mock("./useShortViewport", () => ({
	useShortViewport: () => false,
}));

interface SessionManagerProbe {
	openSession(
		cwd: string,
		sessionPath?: string,
		executionMode?: SessionExecutionMode,
		options?: OpenSessionOptions,
	): Promise<void>;
}

interface Deferred<T> {
	readonly promise: Promise<T>;
	resolve(value: T): void;
}

function deferred<T>(): Deferred<T> {
	let resolvePromise: ((value: T) => void) | undefined;
	const promise = new Promise<T>((resolve) => {
		resolvePromise = resolve;
	});
	return { promise, resolve: (value) => resolvePromise?.(value) };
}

function installStorage(): void {
	const values = new Map<string, string>();
	vi.stubGlobal("localStorage", {
		clear: () => values.clear(),
		getItem: (key: string) => values.get(key) ?? null,
		removeItem: (key: string) => void values.delete(key),
		setItem: (key: string, value: string) => void values.set(key, value),
	});
}

const cwd = "/workspace";
const sessionPath = "/sessions/a.jsonl";

let container: HTMLDivElement | null = null;
let root: Root | null = null;
let manager: SessionManagerProbe | null = null;

beforeEach(() => {
	installStorage();
	vi.resetModules();
	vi.clearAllMocks();
	(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
	vi.spyOn(document, "visibilityState", "get").mockReturnValue("hidden");
	container = document.createElement("div");
	document.body.append(container);
});

afterEach(async () => {
	await act(async () => {
		await Promise.resolve();
		root?.unmount();
	});
	container?.remove();
	root = null;
	container = null;
	manager = null;
	vi.restoreAllMocks();
	vi.unstubAllGlobals();
});

function sessionState(contextPercent: number) {
	return {
		activeToolNames: [],
		contextPercent,
		contextTokens: Math.round(contextPercent * 100),
		contextWindow: 10_000,
		executionMode: "full-access" as const,
		isStreaming: false,
		messageCount: 0,
		model: null,
		scenario: "project" as const,
	};
}

describe("useNewSessionPageModel 进入欢迎页时的会话状态重置", () => {
	it("清掉旧会话的上下文用量，并忽略旧会话之后到达的事件", { timeout: 30_000 }, async () => {
		const { activeSessionAtom, contextUsageAtom } = await import("@shared/store/atoms");
		const { useSessionManager } = await import("../../hooks/useSessionManager");
		const { useNewSessionPageModel } = await import("./useNewSessionPageModel");
		const store = getDefaultStore();
		store.set(activeSessionAtom, null);
		store.set(contextUsageAtom, null);

		let oldHandler: ((event: unknown) => void) | undefined;
		let unsubscribed = false;
		const unsubscribe = vi.fn(() => {
			unsubscribed = true;
		});
		const sessionApi = {
			autoTitle: vi.fn(),
			create: vi.fn(async () => ({ cwd, sessionId: "runtime-a", sessionPath })),
			getFullHistory: vi.fn(async () => []),
			getQueueState: vi.fn(async () => ({ entries: [], paused: false })),
			getSessionPath: vi.fn(async () => sessionPath),
			getState: vi.fn(async () => sessionState(42)),
			openViewer: vi.fn(async () => ({ history: [] })),
			prompt: vi.fn(),
			subscribe: vi.fn(async (_sessionId: string, handler: (event: unknown) => void) => {
				oldHandler = handler;
				return unsubscribe;
			}),
			updateSettings: vi.fn(async () => undefined),
		};
		Object.defineProperty(window, "vetta", {
			configurable: true,
			value: {
				batchTasks: { resumeTaskWithText: vi.fn() },
				config: { get: vi.fn(async () => ({})) },
				dialog: { persistImages: vi.fn() },
				session: withSessionAttach(sessionApi),
				window: { isAlwaysOnTop: async () => false, toggleAlwaysOnTop: async () => false },
			},
		});

		let layoutContextUsage: unknown = "unset";
		function NewSessionProbe(): null {
			useNewSessionPageModel();
			useLayoutEffect(() => {
				layoutContextUsage = store.get(contextUsageAtom);
			});
			return null;
		}

		function Probe({ showNewSession }: { readonly showNewSession: boolean }) {
			manager = useSessionManager();
			return showNewSession ? createElement(NewSessionProbe) : null;
		}

		await act(async () => {
			root = createRoot(container as HTMLDivElement);
			root.render(createElement(Probe, { showNewSession: false }));
		});
		await act(async () => {
			await manager?.openSession(cwd, sessionPath);
		});
		expect(store.get(activeSessionAtom)?.runtimeId).toBe("runtime-a");
		expect(store.get(contextUsageAtom)?.percent).toBe(42);

		await act(async () => {
			root?.render(createElement(Probe, { showNewSession: true }));
		});

		expect(store.get(contextUsageAtom)).toBeNull();
		expect(layoutContextUsage).toBeNull();
		expect(store.get(activeSessionAtom)).toBeNull();
		expect(oldHandler).toBeDefined();

		await act(async () => {
			oldHandler?.({
				channel: "runtime",
				eventId: "event-1",
				schemaVersion: 1,
				sessionId: "runtime-a",
				source: "runtime-core",
				timestamp: 1,
				type: "session.context.state",
				state: {
					sessionId: "runtime-a",
					revision: 2,
					usage: { percent: 42, tokens: 4_200, contextWindow: 10_000 },
					compaction: { eligibility: { status: "unknown" }, status: "idle" },
				},
			});
		});
		expect(store.get(contextUsageAtom)).toBeNull();
		expect(unsubscribed).toBe(true);
	});

	it("上一个项目的会话还在运行时进入欢迎页，插件读不到它的消息，切回后消息仍在", { timeout: 30_000 }, async () => {
		const { activeSessionAtom, chatMessagesAtom } = await import("@shared/store/atoms");
		const { useSessionManager } = await import("../../hooks/useSessionManager");
		const { useNewSessionPageModel } = await import("./useNewSessionPageModel");
		const { pluginHostBridge } = await vi.importActual<
			typeof import("@domains/plugins/runtime/plugin-host-bridge")
		>("@domains/plugins/runtime/plugin-host-bridge");
		const store = getDefaultStore();
		store.set(activeSessionAtom, null);
		store.set(chatMessagesAtom, []);
		const readTexts = () => pluginHostBridge.conversation.getMessages({ limit: 12 }).map((message) => message.text);

		let emit: ((event: unknown) => void) | undefined;
		const history = [
			{
				type: "message",
				entryId: "user-a",
				messageId: "user-a",
				turnId: "turn-done",
				message: { role: "user", content: [{ type: "text", text: "项目 A 的任务" }], timestamp: 1 },
			},
		];
		const sessionApi = {
			autoTitle: vi.fn(),
			create: vi.fn(async () => ({ cwd: "/project-a", sessionId: "runtime-a", sessionPath })),
			getFullHistory: vi.fn(async () => history),
			getQueueState: vi.fn(async () => ({ entries: [], paused: false })),
			getSessionPath: vi.fn(async () => sessionPath),
			getState: vi.fn(async () => ({ ...sessionState(42), isStreaming: true, messageCount: 1 })),
			openViewer: vi.fn(async () => ({ history: [] })),
			prompt: vi.fn(),
			// 会话还有一轮在跑：快照带 runningTurnId，历史立即上屏而不是等空闲再补。
			attach: vi.fn(
				async (
					_sessionId: string,
					handlers: { onSnapshot: (snapshot: unknown) => void; onEvent: (event: unknown) => void },
				) => {
					handlers.onSnapshot({ history, runningTurnId: "turn-a" });
					emit = handlers.onEvent;
					return vi.fn();
				},
			),
			updateSettings: vi.fn(async () => undefined),
		};
		Object.defineProperty(window, "vetta", {
			configurable: true,
			value: {
				batchTasks: { resumeTaskWithText: vi.fn() },
				config: { get: vi.fn(async () => ({})) },
				dialog: { persistImages: vi.fn() },
				session: sessionApi,
				window: { isAlwaysOnTop: async () => false, toggleAlwaysOnTop: async () => false },
			},
		});

		function NewSessionProbe(): null {
			useNewSessionPageModel();
			return null;
		}

		function Probe({ showNewSession }: { readonly showNewSession: boolean }) {
			manager = useSessionManager();
			return showNewSession ? createElement(NewSessionProbe) : null;
		}

		await act(async () => {
			root = createRoot(container as HTMLDivElement);
			root.render(createElement(Probe, { showNewSession: false }));
		});
		await act(async () => {
			await manager?.openSession("/project-a", sessionPath);
		});
		expect(readTexts()).toContain("项目 A 的任务");

		await act(async () => {
			root?.render(createElement(Probe, { showNewSession: true }));
		});
		expect(readTexts()).toEqual([]);

		// 项目 A 仍在后台运行：迟到的消息也不能写进欢迎页。
		await act(async () => {
			emit?.({
				channel: "runtime",
				eventId: "event-late",
				schemaVersion: 1,
				sessionId: "runtime-a",
				source: "runtime-core",
				timestamp: 2,
				type: "conversation.message.appended",
				turnId: "turn-a",
				messageId: "user-late",
				message: { role: "user", content: [{ type: "text", text: "项目 A 的后续消息" }], timestamp: 2 },
			});
		});
		expect(readTexts()).toEqual([]);

		await act(async () => {
			root?.render(createElement(Probe, { showNewSession: false }));
		});
		await act(async () => {
			await manager?.openSession("/project-a", sessionPath);
		});
		expect(readTexts()).toContain("项目 A 的任务");
	});

	it("旧会话水合尚未完成时进入欢迎页，迟到的状态不得回写", { timeout: 30_000 }, async () => {
		const { activeSessionAtom, contextUsageAtom, lastActiveSessionAtom } = await import("@shared/store/atoms");
		const { useSessionManager } = await import("../../hooks/useSessionManager");
		const { useNewSessionPageModel } = await import("./useNewSessionPageModel");
		const store = getDefaultStore();
		store.set(activeSessionAtom, null);
		store.set(contextUsageAtom, null);
		store.set(lastActiveSessionAtom, null);

		const pendingState = deferred<ReturnType<typeof sessionState>>();
		let getStateStarted = false;
		const unsubscribe = vi.fn();
		const sessionApi = {
			autoTitle: vi.fn(),
			create: vi.fn(async () => ({ cwd, sessionId: "runtime-a", sessionPath })),
			getFullHistory: vi.fn(async () => []),
			getQueueState: vi.fn(async () => ({ entries: [], paused: false })),
			getSessionPath: vi.fn(async () => sessionPath),
			getState: vi.fn(async () => {
				getStateStarted = true;
				return pendingState.promise;
			}),
			openViewer: vi.fn(async () => ({ history: [] })),
			prompt: vi.fn(),
			subscribe: vi.fn(async () => unsubscribe),
			updateSettings: vi.fn(async () => undefined),
		};
		Object.defineProperty(window, "vetta", {
			configurable: true,
			value: {
				batchTasks: { resumeTaskWithText: vi.fn() },
				config: { get: vi.fn(async () => ({})) },
				dialog: { persistImages: vi.fn() },
				session: withSessionAttach(sessionApi),
				window: { isAlwaysOnTop: async () => false, toggleAlwaysOnTop: async () => false },
			},
		});

		function NewSessionProbe(): null {
			useNewSessionPageModel();
			return null;
		}

		function Probe({ showNewSession }: { readonly showNewSession: boolean }) {
			manager = useSessionManager();
			return showNewSession ? createElement(NewSessionProbe) : null;
		}

		await act(async () => {
			root = createRoot(container as HTMLDivElement);
			root.render(createElement(Probe, { showNewSession: false }));
		});
		let opening: Promise<void> | undefined;
		await act(async () => {
			opening = manager?.openSession(cwd, sessionPath);
			await Promise.resolve();
		});
		await act(async () => {
			await Promise.resolve();
		});
		expect(getStateStarted).toBe(true);

		await act(async () => {
			root?.render(createElement(Probe, { showNewSession: true }));
		});
		await act(async () => {
			pendingState.resolve(sessionState(42));
			await opening;
		});

		expect(store.get(contextUsageAtom)).toBeNull();
		expect(store.get(activeSessionAtom)).toBeNull();
		expect(store.get(lastActiveSessionAtom)).toBeNull();
	});

	it("被取消的旧会话创建失败后不得改写当前状态或跳转", { timeout: 30_000 }, async () => {
		const { activeSessionAtom, chatMessagesAtom, pendingSessionCreationAtom } = await import("@shared/store/atoms");
		const { useSessionManager } = await import("../../hooks/useSessionManager");
		const { useNewSessionPageModel } = await import("./useNewSessionPageModel");
		const store = getDefaultStore();
		store.set(activeSessionAtom, null);
		store.set(chatMessagesAtom, []);
		store.set(pendingSessionCreationAtom, null);
		mocks.navigate.mockClear();

		const createCalled = deferred<undefined>();
		let rejectCreate: ((reason: unknown) => void) | undefined;
		const sessionApi = {
			autoTitle: vi.fn(),
			create: vi.fn(
				() =>
					new Promise<never>((_resolve, reject) => {
						createCalled.resolve(undefined);
						rejectCreate = reject;
					}),
			),
			getFullHistory: vi.fn(async () => []),
			getQueueState: vi.fn(async () => ({ entries: [], paused: false })),
			getSessionPath: vi.fn(async () => sessionPath),
			getState: vi.fn(),
			openViewer: vi.fn(async () => ({ history: [] })),
			prompt: vi.fn(),
			subscribe: vi.fn(async () => vi.fn()),
			updateSettings: vi.fn(async () => undefined),
		};
		Object.defineProperty(window, "vetta", {
			configurable: true,
			value: {
				batchTasks: { resumeTaskWithText: vi.fn() },
				config: { get: vi.fn(async () => ({})) },
				dialog: { persistImages: vi.fn() },
				session: withSessionAttach(sessionApi),
				window: { isAlwaysOnTop: async () => false, toggleAlwaysOnTop: async () => false },
			},
		});

		function NewSessionProbe(): null {
			useNewSessionPageModel();
			return null;
		}

		function Probe({ showNewSession }: { readonly showNewSession: boolean }) {
			manager = useSessionManager();
			return showNewSession ? createElement(NewSessionProbe) : null;
		}

		await act(async () => {
			root = createRoot(container as HTMLDivElement);
			root.render(createElement(Probe, { showNewSession: false }));
		});
		let opening: Promise<void> | undefined;
		await act(async () => {
			opening = manager?.openSession(cwd, undefined, "full-access", {
				interactionId: "old-create",
				navigateBeforeCreate: true,
			});
			await createCalled.promise;
		});

		await act(async () => {
			root?.render(createElement(Probe, { showNewSession: true }));
		});
		await act(async () => {
			rejectCreate?.(new Error("old create failed"));
			await opening;
		});

		expect(store.get(pendingSessionCreationAtom)).toBeNull();
		expect(store.get(activeSessionAtom)).toBeNull();
		expect(store.get(chatMessagesAtom)).toEqual([]);
		expect(mocks.navigate.mock.calls.map(([target]) => target)).toEqual([{ to: "/" }]);
	});
});
