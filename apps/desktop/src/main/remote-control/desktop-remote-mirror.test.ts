import type { Message } from "@vetta/ai";
import {
	CODING_AGENT_SWARM_BOARD_PAGE,
	CODING_AGENT_SWARM_END,
	CODING_AGENT_SWARM_EXTENSION_ID,
	CODING_AGENT_SWARM_READ_EARLIER,
	CODING_AGENT_SWARM_READ_VIEW,
	CODING_AGENT_SWARM_RESUME_AFTER_RESTART,
	CODING_AGENT_SWARM_UNDO_LANDING,
	CODING_AGENT_WORK_STOP_ALL,
	type CodingAgentSwarmView,
} from "@vetta/coding-agent/session-extensions";
import type {
	RemoteEventName,
	RemoteRequest,
	RemoteSessionSummary,
	RemoteSessionWorktree,
} from "@vetta/remote-control";
import type {
	HistoryEntry,
	PromptAttachmentRef,
	PromptRequest,
	SessionEvent,
	SessionStateSnapshot,
	SettingsPatch,
} from "@vetta/runtime-core";
import { type BoardQuery, type Post, queryBoard } from "@vetta/runtime-swarm";
import { describe, expect, it } from "vitest";
import type { DesktopSessionHistoryInfo } from "../../shared/session-access.js";
import type { SharedSpaceData } from "../../shared/spaces-ipc.js";
import type { DesktopConversationSession } from "../conversations/desktop-conversation-service.js";
import { DesktopUserQuestionBroker } from "../conversations/user-question-broker.js";
import {
	DesktopRemoteMirror,
	type DesktopRemoteMirrorOptions,
	type RemoteMirrorRuntime,
} from "./desktop-remote-mirror.js";
import { RemoteOperationError } from "./remote-error-mapping.js";
import { swarmMember, swarmView } from "./remote-swarm.testing.js";
import { keyForPath } from "./remote-transcript.js";

interface Emitted {
	readonly name: RemoteEventName;
	readonly payload?: unknown;
	readonly sessionId?: string;
}

const CONVERSATION_CWD = "/home/me/.vetta/conversation";
const PROJECT_CWD = "/home/me/project";
const CONVERSATION_PATH = `${CONVERSATION_CWD}/.vetta/sessions/chat.jsonl`;
const PROJECT_PATH = `${PROJECT_CWD}/.vetta/sessions/work.jsonl`;

class FakeRuntime implements RemoteMirrorRuntime {
	readonly handlers = new Map<string, Set<(event: SessionEvent) => void>>();
	readonly runningHandlers = new Set<(path: string, running: boolean, sessionId?: string) => void>();
	readonly messages = new Map<string, Message[]>();
	readonly paths = new Map<string, string>();
	readonly streaming = new Set<string>();
	readonly aborted: string[] = [];
	readonly running = new Set<string>();
	readonly settings: Array<{ sessionId: string; patch: SettingsPatch }> = [];
	model = { provider: "anthropic", id: "claude-fable-5-1", name: "Claude Fable 5.1" };
	thinkingLevel = "off";

	getState(sessionId: string): SessionStateSnapshot {
		if (this.disposed.has(sessionId)) throw new Error(`Session not found: ${sessionId}`);
		return {
			sessionId,
			thinkingLevel: this.thinkingLevel,
			executionMode: "sandbox",
			isStreaming: this.streaming.has(sessionId),
			messageCount: this.messages.get(sessionId)?.length ?? 0,
			contextPercent: 12,
			contextWindow: 200_000,
			activeToolNames: [],
			model: this.model as unknown as SessionStateSnapshot["model"],
		};
	}
	subscribe(sessionId: string, handler: (event: SessionEvent) => void): () => void {
		const set = this.handlers.get(sessionId) ?? new Set();
		set.add(handler);
		this.handlers.set(sessionId, set);
		return () => set.delete(handler);
	}
	emit(sessionId: string, event: Partial<SessionEvent> & { type: string }): void {
		for (const handler of this.handlers.get(sessionId) ?? []) handler({ sessionId, ...event } as SessionEvent);
	}
	getMessages(sessionId: string): Message[] {
		return this.messages.get(sessionId) ?? [];
	}
	getFullHistory(sessionId: string): HistoryEntry[] {
		return this.getMessages(sessionId).map((message) => ({ type: "message", message }) as HistoryEntry);
	}
	/** Session files on disk, by path. */
	readonly files = new Map<string, HistoryEntry[]>();
	async readSessionHistoryFromFile(path: string): Promise<{ history: HistoryEntry[] }> {
		return { history: this.files.get(path) ?? [] };
	}
	getRunningSessionPaths(): string[] {
		return [...this.running];
	}
	onRunningChanged(handler: (path: string, running: boolean, sessionId?: string) => void): () => void {
		this.runningHandlers.add(handler);
		return () => this.runningHandlers.delete(handler);
	}
	setRunning(path: string, sessionId: string, running: boolean): void {
		if (running) this.running.add(path);
		else this.running.delete(path);
		for (const handler of this.runningHandlers) handler(path, running, sessionId);
	}
	readonly disposedHandlers = new Set<(sessionId: string) => void>();
	readonly disposed = new Set<string>();
	onSessionDisposed(handler: (sessionId: string) => void): () => void {
		this.disposedHandlers.add(handler);
		return () => this.disposedHandlers.delete(handler);
	}
	/** Closes a session the way the desktop's idle reclaim does: subscriptions end without an event. */
	dispose(sessionId: string): void {
		this.disposed.add(sessionId);
		this.handlers.delete(sessionId);
		for (const handler of this.disposedHandlers) handler(sessionId);
	}
	getSessionPath(sessionId: string): string | undefined {
		return this.paths.get(sessionId);
	}
	async abort(sessionId: string): Promise<void> {
		this.aborted.push(sessionId);
	}
	/** Session extension endpoints the runtime answers, by token id, per session. */
	readonly extensions = new Map<string, Map<string, (input: unknown) => unknown>>();
	answer(sessionId: string, token: { readonly id: string }, handle: (input: unknown) => unknown): void {
		const endpoints = this.extensions.get(sessionId) ?? new Map();
		endpoints.set(token.id, handle);
		this.extensions.set(sessionId, endpoints);
	}
	hasSessionExtension(sessionId: string, token: { readonly id: string }): boolean {
		return this.extensions.get(sessionId)?.has(token.id) ?? false;
	}
	async invokeSessionExtension<Input, Output>(
		sessionId: string,
		token: { readonly id: string },
		input: Input,
	): Promise<Output> {
		const handle = this.extensions.get(sessionId)?.get(token.id);
		if (!handle) throw new Error(`no endpoint ${token.id}`);
		return handle(input) as Output;
	}
	readSessionAvailableModels() {
		return [
			{
				provider: "anthropic",
				id: "claude-fable-5-1",
				name: "Claude Fable 5.1",
				api: "anthropic-messages",
				reasoning: true,
				input: ["text", "image"],
			},
			{
				provider: "zai",
				id: "glm-5",
				name: "GLM 5",
				api: "zai-openai-completions",
				reasoning: true,
				input: ["text"],
			},
			{ provider: "local", id: "tiny", name: "", api: "openai-completions", reasoning: false, input: ["text"] },
		] as never;
	}
	async updateSettings(sessionId: string, patch: SettingsPatch): Promise<void> {
		this.settings.push({ sessionId, patch });
		if (patch.modelKey) {
			const [provider, id] = patch.modelKey.split("/");
			this.model = { provider: provider ?? "", id: id ?? "", name: id ?? "" };
		}
		if (patch.thinkingLevel) this.thinkingLevel = patch.thinkingLevel;
	}
}

function harness(
	initialSpaces?: SharedSpaceData,
	options: {
		failAssign?: boolean;
		worktreeLabel?: (cwd: string) => RemoteSessionWorktree | undefined;
		pluginViews?: DesktopRemoteMirrorOptions["pluginViews"];
	} = {},
) {
	const worktreeListeners = new Set<() => void>();
	let spaceData = initialSpaces;
	const spaceListeners = new Set<() => void>();
	const assigned: Array<{ path: string; spaceId: string }> = [];
	const runtime = new FakeRuntime();
	const broker = new DesktopUserQuestionBroker();
	const emitted: Emitted[] = [];
	const emittedTo: Array<Emitted & { deviceId: string }> = [];
	const prompts: Array<{
		sessionId: string;
		text: string;
		attachments?: PromptAttachmentRef[];
		promptRef?: PromptRequest["promptRef"];
	}> = [];
	const uploads: Array<{ sessionKey: string; kind: string; name: string; bytes: number }> = [];
	const sessionIds = new Map<string, string>([
		[CONVERSATION_PATH, "rt-chat"],
		[PROJECT_PATH, "rt-work"],
	]);
	for (const [path, id] of sessionIds) runtime.paths.set(id, path);
	const names = new Map<string, string>();
	const deleted = new Set<string>();
	const pins = new Map<string, number>();
	const pinListeners = new Set<() => void>();
	const archives = new Map<string, number>();
	const archiveListeners = new Set<() => void>();
	const catalogListeners = new Set<() => void>();
	const entries = (cwd: string): DesktopSessionHistoryInfo[] =>
		listedEntries(cwd)
			.filter((entry) => !deleted.has(entry.path))
			.map((entry) => (names.has(entry.path) ? { ...entry, name: names.get(entry.path) } : entry));
	const listedEntries = (cwd: string): DesktopSessionHistoryInfo[] =>
		cwd === CONVERSATION_CWD
			? [
					{
						id: "chat",
						path: CONVERSATION_PATH,
						// Each conversation session runs in its own workspace under the root (ADR-0007).
						cwd: `${CONVERSATION_CWD}/chat`,
						name: "整理周报",
						firstMessage: "帮我整理周报",
						modifiedAt: 200,
						lastMessagePreview: "已完成",
						access: { readHistory: true, resume: true, rename: true, delete: true },
					},
				]
			: cwd === PROJECT_CWD
				? [
						{
							id: "work",
							path: PROJECT_PATH,
							cwd: PROJECT_CWD,
							firstMessage: "修复登录页 bug",
							modifiedAt: 100,
							access: { readHistory: true, resume: true, rename: true, delete: true },
						},
					]
				: [];
	const open = async (path: string): Promise<DesktopConversationSession> => {
		const sessionId = sessionIds.get(path) ?? "rt-new";
		runtime.disposed.delete(sessionId);
		return {
			sessionId,
			sessionPath: path,
			cwd: path.startsWith(PROJECT_CWD) ? PROJECT_CWD : CONVERSATION_CWD,
			listCwd: path.startsWith(PROJECT_CWD) ? PROJECT_CWD : CONVERSATION_CWD,
			source: "interactive",
		};
	};
	const createdProjects: Array<{ cwd: string; name: string }> = [];
	const skillScopes: Array<string | undefined> = [];
	const fileCalls: Array<{ method: string; cwd: string; payload: unknown }> = [];
	const mirror = new DesktopRemoteMirror({
		runtime,
		conversations: {
			listSessions: async (cwd) => entries(cwd),
			openSession: open,
			createSession: async (config) => {
				const path = `${config?.cwd ?? CONVERSATION_CWD}/.vetta/sessions/new.jsonl`;
				runtime.paths.set("rt-new", path);
				return open(path);
			},
			promptInteractiveSession: async (sessionId, prompt) => {
				prompts.push({
					sessionId,
					text: prompt.text,
					...(prompt.attachments ? { attachments: prompt.attachments } : {}),
					...(prompt.promptRef ? { promptRef: prompt.promptRef } : {}),
				});
				return { status: "completed" } as never;
			},
		},
		questions: broker,
		listProjects: async () => [{ cwd: PROJECT_CWD, name: "project" }, ...createdProjects],
		createProject: async (name) => {
			if (name === "project") return { status: "exists" };
			const path = `/code/${name}`;
			createdProjects.push({ cwd: path, name });
			return { status: "created", project: { path, name } };
		},
		listSkills: async (cwd) => {
			skillScopes.push(cwd);
			return [{ name: "pdf", description: "PDF", type: "skill", source: "builtin" }];
		},
		conversationCwd: CONVERSATION_CWD,
		conversationLabel: "对话",
		isConversationCwd: (cwd) => cwd.startsWith(CONVERSATION_CWD),
		emit: async (name, payload, sessionId) => {
			emitted.push({ name, payload, sessionId });
		},
		emitTo: async (deviceId, name, payload, sessionId) => {
			emittedTo.push({ deviceId, name, payload, sessionId });
		},
		deviceStatus: () => ({ deviceName: "MacBook", lanEndpoints: [], relayEnabled: true, runningSessionCount: 0 }),
		saveUpload: async (sessionKey, upload) => {
			uploads.push({ sessionKey, kind: upload.kind, name: upload.name, bytes: upload.bytes.byteLength });
			return `/uploads/${uploads.length}/${upload.name}`;
		},
		files: {
			list: async (cwd, payload) => {
				fileCalls.push({ method: "list", cwd, payload });
				return { path: "", entries: [] };
			},
			stat: async (cwd, payload) => {
				fileCalls.push({ method: "stat", cwd, payload });
				throw new RemoteOperationError("forbidden", "no");
			},
			read: async (cwd, payload) => {
				fileCalls.push({ method: "read", cwd, payload });
				return { data: "", offset: 0, totalSize: 0, modifiedAt: 1, mimeType: "text/plain" };
			},
		},
		sessionCommands: {
			rename: async (path, name) => void names.set(path, name),
			delete: async (path) => void deleted.add(path),
		},
		pins: {
			list: () => pins,
			set: (path, pinned) => {
				if (pinned) pins.set(path, pins.size + 1);
				else pins.delete(path);
				for (const listener of pinListeners) listener();
			},
			onChanged: (listener) => {
				pinListeners.add(listener);
				return () => pinListeners.delete(listener);
			},
		},
		archives: {
			list: () => archives,
			onChanged: (listener) => {
				archiveListeners.add(listener);
				return () => archiveListeners.delete(listener);
			},
		},
		onCatalogChanged: (listener) => {
			catalogListeners.add(listener);
			return () => catalogListeners.delete(listener);
		},
		...(initialSpaces
			? {
					spaces: {
						read: async () => spaceData ?? initialSpaces,
						assignConversation: async (path: string, spaceId: string) => {
							if (options.failAssign) throw new Error("disk full");
							assigned.push({ path, spaceId });
							const current = spaceData ?? initialSpaces;
							spaceData = { ...current, conversations: { ...current.conversations, [path]: spaceId } };
						},
						assignProject: async (path: string, spaceId: string) => {
							if (options.failAssign) throw new Error("disk full");
							const current = spaceData ?? initialSpaces;
							spaceData = { ...current, projects: { ...current.projects, [path]: spaceId } };
						},
						onChanged: (listener: () => void) => {
							spaceListeners.add(listener);
							return () => spaceListeners.delete(listener);
						},
					},
				}
			: {}),
		...(options.worktreeLabel
			? {
					worktrees: {
						label: (cwd: string) => options.worktreeLabel?.(cwd),
						onChanged: (listener: () => void) => {
							worktreeListeners.add(listener);
							return () => worktreeListeners.delete(listener);
						},
					},
				}
			: {}),
		...(options.pluginViews ? { pluginViews: options.pluginViews } : {}),
		coalesceMs: 5,
		swarmCoalesceMs: 5,
		listRefreshMs: 5,
	});
	const request = (method: RemoteRequest["method"], payload?: unknown, sessionId?: string, deviceId?: string) =>
		mirror.handleRequest({ type: "request", requestId: "r", method, payload, sessionId }, deviceId);
	const changeCatalog = () => {
		for (const listener of catalogListeners) listener();
	};
	return {
		runtime,
		broker,
		emitted,
		emittedTo,
		prompts,
		uploads,
		mirror,
		request,
		names,
		deleted,
		pins,
		archives,
		changeArchives: () => {
			for (const listener of archiveListeners) listener();
		},
		changeCatalog,
		changeWorktrees: () => {
			for (const listener of worktreeListeners) listener();
		},
		assigned,
		changeSpaces: (next: SharedSpaceData) => {
			spaceData = next;
			for (const listener of spaceListeners) listener();
		},
		skillScopes,
		fileCalls,
	};
}

const flush = () => new Promise((resolve) => setTimeout(resolve, 15));

describe("DesktopRemoteMirror", () => {
	it("lists sessions across the conversation root and every project with opaque ids", async () => {
		const { mirror, request, runtime } = harness();
		await mirror.start();
		runtime.running.add(PROJECT_PATH);
		const result = (await request("session.list")) as { sessions: Array<Record<string, unknown>> };
		expect(
			result.sessions.map((session) => [session.id, session.title, session.projectName, session.status]),
		).toEqual([
			[keyForPath(CONVERSATION_PATH), "整理周报", "对话", "idle"],
			[keyForPath(PROJECT_PATH), "修复登录页 bug", "project", "running"],
		]);
		expect(JSON.stringify(result)).not.toContain(".jsonl");
		const projects = (await request("project.list")) as { projects: Array<Record<string, unknown>> };
		expect(projects.projects.map((project) => [project.name, project.kind, project.sessionCount])).toEqual([
			["对话", "conversation", 1],
			["project", "project", 1],
		]);
		mirror.stop();
	});

	it("tells the phone which sessions run in a worktree, and when that worktree is gone", async () => {
		let label: RemoteSessionWorktree = { branch: "vetta/fix-login" };
		const { mirror, request, emitted, changeWorktrees } = harness(undefined, {
			worktreeLabel: (cwd) => (cwd === PROJECT_CWD ? label : undefined),
		});
		await mirror.start();
		const listed = (await request("session.list")) as { sessions: RemoteSessionSummary[] };
		expect(listed.sessions.map((session) => [session.projectName, session.worktree])).toEqual([
			["对话", undefined],
			["project", { branch: "vetta/fix-login" }],
		]);

		label = { removed: true };
		emitted.length = 0;
		changeWorktrees();
		await flush();
		const pushed = emitted.find((event) => event.name === "session.list")?.payload as {
			sessions: RemoteSessionSummary[];
		};
		expect(pushed.sessions.find((session) => session.projectName === "project")?.worktree).toEqual({
			removed: true,
		});
		mirror.stop();
	});

	it("keeps skills as text and echoes what the phone typed", async () => {
		const { mirror, request, emitted, prompts } = harness();
		await mirror.start();
		await request("session.list");
		const key = keyForPath(CONVERSATION_PATH);
		await request("session.open", undefined, key);

		await request("session.prompt", { text: '@skill:"pdf tools" 写周报' }, key);
		expect(prompts).toEqual([{ sessionId: "rt-chat", text: '@skill:"pdf tools" 写周报' }]);
		expect(emitted.find((event) => event.name === "session.message")?.payload).toMatchObject({
			kind: "user",
			text: '@skill:"pdf tools" 写周报',
		});
		mirror.stop();
	});

	it("lists skills scoped to a known project only, without needing a session", async () => {
		const { request, skillScopes } = harness();
		const result = (await request("skill.list", { cwd: PROJECT_CWD })) as { skills: Array<{ name: string }> };
		expect(result.skills.map((skill) => skill.name)).toEqual(["pdf"]);
		await request("skill.list", { cwd: "/etc" });
		await request("skill.list", { cwd: CONVERSATION_CWD });
		await request("skill.list");
		expect(skillScopes).toEqual([PROJECT_CWD, undefined, undefined, undefined]);
	});

	it("sends the first piece of a reply at once and batches the rest of each window", async () => {
		const { mirror, request, runtime, emitted } = harness();
		await mirror.start();
		await request("session.list");
		await request("session.open", undefined, keyForPath(CONVERSATION_PATH));
		const deltas = () =>
			emitted
				.filter((event) => (event.payload as { kind?: string }).kind === "assistant_delta")
				.map((event) => (event.payload as { text: string }).text);
		const say = (delta: string) =>
			runtime.emit("rt-chat", { channel: "assistant", type: "text_delta", contentIndex: 0, delta } as never);

		say("A");
		await Promise.resolve();
		expect(deltas()).toEqual(["A"]);
		say("B");
		say("C");
		await Promise.resolve();
		expect(deltas()).toEqual(["A"]);
		await flush();
		expect(deltas()).toEqual(["A", "BC"]);

		// After a quiet window the next piece is immediate again.
		await flush();
		say("D");
		await Promise.resolve();
		expect(deltas()).toEqual(["A", "BC", "D"]);
		mirror.stop();
	});

	it("lets the phone carry on in a session the desktop closed while idle", async () => {
		const { mirror, request, runtime, emitted, prompts } = harness();
		await mirror.start();
		await request("session.list");
		const key = keyForPath(CONVERSATION_PATH);
		await request("session.open", undefined, key);

		runtime.dispose("rt-chat");
		await request("session.list");
		await request("session.prompt", { text: "继续" }, key);
		expect(prompts).toEqual([{ sessionId: "rt-chat", text: "继续" }]);

		// The reopened session has the same id, so the phone only hears it through a new subscription.
		emitted.length = 0;
		runtime.emit("rt-chat", { type: "session.lifecycle", phase: "agent_end" } as never);
		expect(runtime.handlers.get("rt-chat")?.size).toBe(1);
		mirror.stop();
	});

	it("runs a phone-originated turn: echoes the prompt, streams coalesced text and tool phases, ends the turn", async () => {
		const { mirror, request, runtime, emitted, prompts } = harness();
		await mirror.start();
		await request("session.list");
		const key = keyForPath(CONVERSATION_PATH);

		const opened = (await request("session.open", undefined, key)) as { state: { status: string; model?: string } };
		expect(opened.state).toMatchObject({ status: "idle", model: "Claude Fable 5.1" });

		await request("session.prompt", { text: "继续" }, key);
		expect(prompts).toEqual([{ sessionId: "rt-chat", text: "继续" }]);
		expect(
			emitted.map((event) => [
				event.name,
				(event.payload as { kind?: string; status?: string }).kind ?? (event.payload as { status?: string }).status,
			]),
		).toEqual([
			["session.message", "user"],
			["session.state", "running"],
		]);
		emitted.length = 0;

		// The runtime now reports the turn; the user message must not be echoed twice.
		runtime.messages.set("rt-chat", [{ role: "user", content: "继续", timestamp: 5 } as Message]);
		runtime.emit("rt-chat", { type: "session.lifecycle", phase: "agent_start" } as never);
		runtime.emit("rt-chat", { channel: "assistant", type: "text_delta", contentIndex: 0, delta: "好" } as never);
		runtime.emit("rt-chat", { channel: "assistant", type: "text_delta", contentIndex: 0, delta: "的" } as never);
		runtime.emit("rt-chat", { channel: "assistant", type: "text_delta", contentIndex: 0, delta: "，" } as never);
		runtime.emit("rt-chat", {
			type: "tool.start",
			toolCallId: "t1",
			toolName: "web_search",
			args: { q: "x" },
		} as never);
		runtime.emit("rt-chat", {
			type: "tool.end",
			toolCallId: "t1",
			toolName: "web_search",
			isError: false,
			result: "ok",
			durationMs: 12,
		} as never);
		runtime.emit("rt-chat", {
			channel: "assistant",
			type: "text_delta",
			contentIndex: 0,
			delta: "完成了。",
		} as never);
		runtime.emit("rt-chat", { type: "session.lifecycle", phase: "agent_end" } as never);
		await flush();

		const names = emitted
			.filter((event) => event.name !== "session.list")
			.map((event) => `${event.name}:${JSON.stringify(event.payload)}`);
		expect(names.filter((name) => name.includes('"kind":"user"'))).toEqual([]);
		// The first piece goes out at once; what follows inside the window is batched.
		expect(names).toContain('session.message:{"kind":"assistant_delta","text":"好"}');
		expect(names).toContain('session.message:{"kind":"assistant_delta","text":"的，"}');
		expect(names).toContain(
			'session.tool:{"toolCallId":"t1","toolName":"web_search","phase":"started","args":"{\\"q\\":\\"x\\"}"}',
		);
		expect(names).toContain('session.message:{"kind":"assistant_delta","text":"完成了。"}');
		expect(names.some((name) => name.startsWith('session.message:{"kind":"turn_end"'))).toBe(true);
		expect(names.at(-1)).toBe('session.state:{"status":"completed"}');
		expect(emitted.filter((event) => event.name !== "session.list").every((event) => event.sessionId === key)).toBe(
			true,
		);
		mirror.stop();
	});

	it("replays a desktop-originated user message and relays questions both ways", async () => {
		const { mirror, request, runtime, emitted, broker } = harness();
		await mirror.start();
		await request("session.list");
		const key = keyForPath(PROJECT_PATH);

		// The desktop window starts a turn: the mirror follows it via running-changed.
		runtime.messages.set("rt-work", [{ role: "user", content: "把测试跑一遍", timestamp: 10 } as Message]);
		runtime.setRunning(PROJECT_PATH, "rt-work", true);
		await flush();
		runtime.emit("rt-work", { type: "session.lifecycle", phase: "agent_start" } as never);
		await flush();
		expect(
			emitted.some(
				(event) => event.name === "session.message" && (event.payload as { text?: string }).text === "把测试跑一遍",
			),
		).toBe(true);
		expect(emitted.some((event) => event.name === "session.list")).toBe(true);
		emitted.length = 0;

		broker.setInteractiveHandler(() => new Promise(() => undefined));
		const pending = broker.handle({
			requestId: "q1",
			sessionId: "rt-work",
			questions: [{ question: "覆盖旧文件？", header: "确认", options: [{ label: "是", description: "" }] }],
		});
		await flush();
		expect(emitted.map((event) => event.name)).toEqual(["session.input", "session.state"]);
		expect(emitted[1]?.payload).toMatchObject({ status: "waiting_input", pendingQuestion: { requestId: "q1" } });

		// The turn keeps reporting usage while it waits; that must not tell the phone the question is gone.
		runtime.emit("rt-work", { type: "usage.update", contextPercent: 40 } as never);
		await flush();
		expect(emitted[2]).toMatchObject({
			name: "session.state",
			payload: { status: "waiting_input", contextPercent: 40, pendingQuestion: { requestId: "q1" } },
		});
		emitted.splice(2);

		await request(
			"session.respond",
			{ requestId: "q1", cancelled: false, answers: [{ question: "覆盖旧文件？", answers: ["是"] }] },
			key,
		);
		await expect(pending).resolves.toEqual({
			cancelled: false,
			answers: [{ question: "覆盖旧文件？", answers: ["是"] }],
		});
		await flush();
		expect(emitted.map((event) => event.name)).toEqual([
			"session.input",
			"session.state",
			"session.input",
			"session.state",
		]);
		expect(emitted[2]?.payload).toEqual({ kind: "resolved", requestId: "q1" });
		expect(emitted[3]?.payload).not.toHaveProperty("pendingQuestion");

		await request("session.abort", undefined, key);
		expect(runtime.aborted).toEqual(["rt-work"]);
		mirror.stop();
	});

	it("stops the work a turn spawned along with the turn, as the desktop's stop button does", async () => {
		const { mirror, request, runtime } = harness();
		await mirror.start();
		await request("session.list");
		const key = keyForPath(PROJECT_PATH);
		await request("session.open", undefined, key);
		let stopped = 0;
		runtime.answer("rt-work", CODING_AGENT_WORK_STOP_ALL, () => ++stopped);

		await request("session.abort", undefined, key);

		expect(runtime.aborted).toEqual(["rt-work"]);
		expect(stopped).toBe(1);
		mirror.stop();
	});

	it("hands a prompt the pictures and files the phone uploaded first, each upload used once", async () => {
		const { mirror, request, prompts, uploads } = harness();
		await mirror.start();
		await request("session.list");
		const key = keyForPath(CONVERSATION_PATH);
		const photo = (await request(
			"session.upload",
			{
				kind: "image",
				name: "photo.jpg",
				mimeType: "image/jpeg",
				data: Buffer.from("jpeg bytes").toString("base64"),
			},
			key,
		)) as { uploadId: string };
		const notes = (await request(
			"session.upload",
			{ kind: "file", name: "notes.txt", mimeType: "text/plain", data: Buffer.from("hello").toString("base64") },
			key,
		)) as { uploadId: string };
		expect(uploads).toEqual([
			{ sessionKey: key, kind: "image", name: "photo.jpg", bytes: 10 },
			{ sessionKey: key, kind: "file", name: "notes.txt", bytes: 5 },
		]);

		await request("session.prompt", { text: "看看这些", attachments: [photo.uploadId, notes.uploadId] }, key);
		expect(prompts).toEqual([
			{
				sessionId: "rt-chat",
				text: "看看这些",
				attachments: [
					{ kind: "image", path: "/uploads/1/photo.jpg" },
					{ kind: "file", path: "/uploads/2/notes.txt" },
				],
			},
		]);
		await expect(
			request("session.prompt", { text: "again", attachments: [photo.uploadId] }, key),
		).rejects.toMatchObject({ code: "not_found" });
		mirror.stop();
	});

	it("keeps an upload usable when the prompt is refused as busy, and gives it to only one prompt after that", async () => {
		const { mirror, request, prompts, runtime } = harness();
		await mirror.start();
		await request("session.list");
		const key = keyForPath(CONVERSATION_PATH);
		const { uploadId } = (await request(
			"session.upload",
			{ kind: "file", name: "notes.txt", mimeType: "text/plain", data: Buffer.from("hello").toString("base64") },
			key,
		)) as { uploadId: string };
		const send = () => request("session.prompt", { text: "看看这个", attachments: [uploadId] }, key);

		runtime.streaming.add("rt-chat");
		await expect(send()).rejects.toMatchObject({ code: "busy" });
		await expect(send()).rejects.toMatchObject({ code: "busy" });
		expect(prompts).toEqual([]);

		runtime.streaming.delete("rt-chat");
		const [first, second] = await Promise.allSettled([send(), send()]);
		expect(first).toMatchObject({ status: "fulfilled", value: { accepted: true } });
		expect(second).toMatchObject({ status: "rejected", reason: { code: "not_found" } });
		expect(prompts).toEqual([
			{
				sessionId: "rt-chat",
				text: "看看这个",
				attachments: [{ kind: "file", path: "/uploads/1/notes.txt" }],
			},
		]);
		mirror.stop();
	});

	it("refuses uploads that are empty, oversized, or used from another session", async () => {
		const { mirror, request } = harness();
		await mirror.start();
		await request("session.list");
		const chat = keyForPath(CONVERSATION_PATH);
		const work = keyForPath(PROJECT_PATH);
		await expect(request("session.upload", { kind: "file", name: "x", data: "" }, chat)).rejects.toMatchObject({
			code: "invalid_frame",
		});
		const huge = Buffer.alloc(800 * 1024).toString("base64");
		await expect(request("session.upload", { kind: "file", name: "x", data: huge }, chat)).rejects.toMatchObject({
			code: "invalid_frame",
		});
		const upload = (await request(
			"session.upload",
			{ kind: "file", name: "a.txt", mimeType: "text/plain", data: Buffer.from("a").toString("base64") },
			chat,
		)) as { uploadId: string };
		await expect(
			request("session.prompt", { text: "hi", attachments: [upload.uploadId] }, work),
		).rejects.toMatchObject({ code: "not_found" });
		mirror.stop();
	});

	it("lists models with the desktop's thinking menu and switches model and level", async () => {
		const { mirror, request, runtime } = harness();
		await mirror.start();
		await request("session.list");
		const key = keyForPath(CONVERSATION_PATH);
		const listed = (await request("model.list", undefined, key)) as { models: Array<Record<string, unknown>> };
		expect(listed.models.map((model) => [model.key, model.name, model.thinkingLevels, model.supportsImage])).toEqual([
			["anthropic/claude-fable-5-1", "Claude Fable 5.1", ["off", "low", "medium", "high"], true],
			["zai/glm-5", "GLM 5", ["none", "minimal", "low", "medium", "high", "max"], false],
			["local/tiny", "tiny", [], false],
		]);

		const configured = (await request("session.configure", { modelKey: "zai/glm-5", thinkingLevel: "max" }, key)) as {
			state: Record<string, unknown>;
		};
		expect(runtime.settings).toEqual([
			{ sessionId: "rt-chat", patch: { modelKey: "zai/glm-5", thinkingLevel: "max" } },
		]);
		expect(configured.state).toMatchObject({ modelKey: "zai/glm-5", thinkingLevel: "max" });
		await expect(request("session.configure", { modelKey: "nope/none" }, key)).rejects.toMatchObject({
			code: "not_found",
		});
		runtime.streaming.add("rt-chat");
		await expect(request("session.configure", { thinkingLevel: "low" }, key)).rejects.toMatchObject({ code: "busy" });
		mirror.stop();
	});

	it("rejects prompts for busy sessions and unknown ids with protocol-mappable errors", async () => {
		const { mirror, request, runtime } = harness();
		await mirror.start();
		await request("session.list");
		const key = keyForPath(CONVERSATION_PATH);
		await request("session.open", undefined, key);
		runtime.streaming.add("rt-chat");
		await expect(request("session.prompt", { text: "again" }, key)).rejects.toMatchObject({ code: "busy" });
		await expect(request("session.open", undefined, "nope")).rejects.toMatchObject({ code: "not_found" });
		mirror.stop();
	});

	it("renames a session the way the sidebar does and returns the new title", async () => {
		const { mirror, request, names } = harness();
		await mirror.start();
		await request("session.list");
		const key = keyForPath(PROJECT_PATH);
		const renamed = (await request("session.rename", { title: "  修登录页  " }, key)) as {
			session: { title: string };
		};
		expect(names.get(PROJECT_PATH)).toBe("修登录页");
		expect(renamed.session.title).toBe("修登录页");
		await expect(request("session.rename", { title: "   " }, key)).rejects.toMatchObject({ code: "invalid_frame" });
		mirror.stop();
	});

	it("pins and unpins through the desktop's pins and keeps pinned sessions listed", async () => {
		const { mirror, request, emitted } = harness();
		await mirror.start();
		await request("session.list");
		const key = keyForPath(PROJECT_PATH);
		const pinned = (await request("session.pin", { pinned: true }, key)) as { session: { pinnedAt?: number } };
		expect(pinned.session.pinnedAt).toBe(1);
		await flush();
		expect(emitted.some((event) => event.name === "session.list")).toBe(true);
		const unpinned = (await request("session.pin", { pinned: false }, key)) as { session: { pinnedAt?: number } };
		expect(unpinned.session.pinnedAt).toBeUndefined();
		mirror.stop();
	});

	it("tells the phone when the desktop pins, renames or deletes a session", async () => {
		const { mirror, request, emitted, pins, changeCatalog } = harness();
		await mirror.start();
		await request("session.list");
		pins.set(CONVERSATION_PATH, 7);
		changeCatalog();
		await flush();
		const lists = emitted.filter((event) => event.name === "session.list");
		expect(lists).toHaveLength(1);
		const sessions = (lists[0]?.payload as { sessions: Array<{ id: string; pinnedAt?: number }> }).sessions;
		expect(sessions.find((session) => session.id === keyForPath(CONVERSATION_PATH))?.pinnedAt).toBe(7);
		mirror.stop();
	});

	it("hides desktop-archived sessions from phone session.list and restores them on unarchive", async () => {
		const { mirror, request, emitted, archives, changeArchives } = harness();
		await mirror.start();
		const initial = (await request("session.list")) as { sessions: Array<{ id: string }> };
		const chatKey = keyForPath(CONVERSATION_PATH);
		expect(initial.sessions.some((session) => session.id === chatKey)).toBe(true);

		archives.set(CONVERSATION_PATH, 100);
		changeArchives();
		await flush();
		const afterArchive = emitted.filter((event) => event.name === "session.list");
		expect(afterArchive).toHaveLength(1);
		const archivedPayload = afterArchive[0]?.payload as { sessions: Array<{ id: string }> };
		expect(archivedPayload.sessions.some((session) => session.id === chatKey)).toBe(false);

		archives.delete(CONVERSATION_PATH);
		changeArchives();
		await flush();
		const afterUnarchive = emitted.filter((event) => event.name === "session.list");
		expect(afterUnarchive).toHaveLength(2);
		const unarchivedPayload = afterUnarchive[1]?.payload as { sessions: Array<{ id: string }> };
		expect(unarchivedPayload.sessions.some((session) => session.id === chatKey)).toBe(true);
		mirror.stop();
	});

	it("deletes an idle session and forgets it, but refuses one mid-turn", async () => {
		const { mirror, request, runtime, deleted } = harness();
		await mirror.start();
		await request("session.list");
		const chat = keyForPath(CONVERSATION_PATH);
		await request("session.open", undefined, chat);
		runtime.streaming.add("rt-chat");
		await expect(request("session.delete", undefined, chat)).rejects.toMatchObject({ code: "busy" });
		expect(deleted.size).toBe(0);
		runtime.streaming.delete("rt-chat");
		expect(await request("session.delete", undefined, chat)).toEqual({ deleted: true });
		expect([...deleted]).toEqual([CONVERSATION_PATH]);
		await expect(request("session.open", undefined, chat)).rejects.toMatchObject({ code: "not_found" });
		const list = (await request("session.list")) as { sessions: Array<{ id: string }> };
		expect(list.sessions.map((session) => session.id)).toEqual([keyForPath(PROJECT_PATH)]);
		mirror.stop();
	});

	it("answers file requests against the session's own working directory, not its project", async () => {
		const { request, fileCalls } = harness();
		await request("session.list");
		const key = keyForPath(CONVERSATION_PATH);
		await request("file.list", { path: "out" }, key);
		await request("file.read", { path: "a.md", offset: 0 }, key);
		await expect(request("file.stat", { path: "~/.ssh/id_rsa" }, key)).rejects.toMatchObject({ code: "forbidden" });
		expect(fileCalls).toEqual([
			{ method: "list", cwd: `${CONVERSATION_CWD}/chat`, payload: { path: "out" } },
			{ method: "read", cwd: `${CONVERSATION_CWD}/chat`, payload: { path: "a.md", offset: 0 } },
			{ method: "stat", cwd: `${CONVERSATION_CWD}/chat`, payload: { path: "~/.ssh/id_rsa" } },
		]);
		await expect(request("file.list", {}, "unknown")).rejects.toMatchObject({ code: "not_found" });
	});

	it("answers tool.result with the whole result that history only previews", async () => {
		const { mirror, request, runtime } = harness();
		await mirror.start();
		await request("session.list");
		const key = keyForPath(CONVERSATION_PATH);
		await request("session.open", undefined, key);
		const text = JSON.stringify({ results: Array.from({ length: 100 }, (_, id) => ({ id, name: `小区 ${id}` })) });
		runtime.messages.set("rt-chat", [
			{
				role: "toolResult",
				toolCallId: "t1",
				toolName: "jsk_focus_parcels",
				content: [{ type: "text", text }],
				isError: false,
				timestamp: 5,
			} as Message,
		]);

		expect(await request("tool.result", { toolCallId: "t1" }, key)).toEqual({
			toolCallId: "t1",
			toolName: "jsk_focus_parcels",
			result: text,
			isError: false,
		});
		await expect(request("tool.result", { toolCallId: "t9" }, key)).rejects.toMatchObject({ code: "not_found" });
		await expect(request("tool.result", {}, key)).rejects.toMatchObject({ code: "invalid_frame" });
		await expect(request("tool.result", { toolCallId: "t1" }, "unknown")).rejects.toMatchObject({
			code: "not_found",
		});
		mirror.stop();
	});

	it("answers tool.call with the whole arguments and result, and no result while the call runs", async () => {
		const { mirror, request, runtime } = harness();
		await mirror.start();
		await request("session.list");
		const key = keyForPath(CONVERSATION_PATH);
		await request("session.open", undefined, key);
		const view = { type: "form", fields: Array.from({ length: 80 }, (_, id) => ({ id, label: `字段 ${id}` })) };
		runtime.messages.set("rt-chat", [
			{
				role: "assistant",
				content: [
					{ type: "toolCall", id: "t1", name: "render_ui", arguments: { view } },
					{ type: "toolCall", id: "t2", name: "render_ui", arguments: { view: "pending" } },
				],
				stopReason: "toolUse",
				timestamp: 4,
			} as unknown as Message,
			{
				role: "toolResult",
				toolCallId: "t1",
				toolName: "render_ui",
				content: [{ type: "text", text: "rendered" }],
				isError: false,
				timestamp: 5,
			} as Message,
		]);

		expect(await request("tool.call", { toolCallId: "t1" }, key)).toEqual({
			toolCallId: "t1",
			toolName: "render_ui",
			args: JSON.stringify({ view }),
			result: "rendered",
			isError: false,
		});
		expect(await request("tool.call", { toolCallId: "t2" }, key)).toEqual({
			toolCallId: "t2",
			toolName: "render_ui",
			args: JSON.stringify({ view: "pending" }),
		});
		await expect(request("tool.call", { toolCallId: "t9" }, key)).rejects.toMatchObject({ code: "not_found" });
		await expect(request("tool.call", {}, key)).rejects.toMatchObject({ code: "invalid_frame" });
		mirror.stop();
	});

	describe("plugin views", () => {
		const views = { hostVersion: "abc", views: [] };
		function stub() {
			const listeners = new Set<() => void>();
			const calls: string[] = [];
			return {
				listeners,
				calls,
				host: {
					snapshot: async () => views,
					asset: async (payload: unknown) => {
						calls.push(`asset:${JSON.stringify(payload)}`);
						return { data: "", offset: 0, size: 0, mimeType: "text/plain" };
					},
					call: async (payload: unknown) => {
						calls.push(`call:${JSON.stringify(payload)}`);
						return { result: null };
					},
					onChanged: (listener: () => void) => {
						listeners.add(listener);
						return () => listeners.delete(listener);
					},
				},
			};
		}

		it("answers the plugin requests from the views host and pushes the list when it changes", async () => {
			const { host, listeners, calls } = stub();
			const { mirror, request } = harness(undefined, { pluginViews: host });
			expect(listeners.size).toBe(0);
			await mirror.start();
			expect(listeners.size).toBe(1);

			expect(await request("plugin.views")).toEqual(views);
			await request("plugin.asset", { revision: "abc", path: "index.html" });
			await request("plugin.call", { pluginId: "p", method: "storage.list", args: [] });
			expect(calls).toEqual([
				'asset:{"revision":"abc","path":"index.html"}',
				'call:{"pluginId":"p","method":"storage.list","args":[]}',
			]);

			for (const listener of listeners) listener();
			await flush();
			mirror.stop();
			expect(listeners.size).toBe(0);
		});

		it("pushes a changed list only to phones that asked for the plugin views", async () => {
			const { host, listeners } = stub();
			const { mirror, request, emitted, emittedTo } = harness(undefined, { pluginViews: host });
			await mirror.start();
			const change = async () => {
				for (const listener of listeners) listener();
				await flush();
			};

			// Nobody asked: a released phone app does not know the event and would drop the link.
			await change();
			expect(emittedTo).toEqual([]);

			await request("plugin.views", undefined, undefined, "new-phone");
			await request("session.list", undefined, undefined, "old-phone");
			await change();
			expect(emittedTo).toEqual([
				{ deviceId: "new-phone", name: "plugin.views", payload: views, sessionId: undefined },
			]);
			// Never a broadcast, which the hub journals and replays for every online device.
			expect(emitted.filter((event) => event.name === "plugin.views")).toEqual([]);

			// A phone that went offline asks again when it comes back.
			emittedTo.length = 0;
			mirror.forgetDevice("new-phone");
			await change();
			expect(emittedTo).toEqual([]);
			mirror.stop();
		});

		it("answers not_found where the plugin runtime is not wired in", async () => {
			const { mirror, request } = harness();
			await mirror.start();
			for (const method of ["plugin.views", "plugin.asset", "plugin.call"] as const) {
				await expect(request(method, {})).rejects.toMatchObject({ code: "not_found" });
			}
			mirror.stop();
		});
	});

	describe("swarm", () => {
		const working = swarmView([swarmMember("api", 0, { kind: "working", retry: null })], { kind: "running" }, 0.5);
		const pushView = (runtime: FakeRuntime, view: CodingAgentSwarmView | null) =>
			runtime.emit("rt-work", {
				type: "session.extension",
				extensionId: CODING_AGENT_SWARM_EXTENSION_ID,
				event: "view",
				payload: view,
			} as never);

		it("answers a phone's session.swarm with the coordinator session's swarm", async () => {
			const { mirror, request, runtime } = harness();
			await mirror.start();
			await request("session.list");
			const key = keyForPath(PROJECT_PATH);
			runtime.answer("rt-work", CODING_AGENT_SWARM_READ_VIEW, () => working);

			expect(await request("session.swarm", undefined, key, "phone")).toEqual({
				swarm: {
					phase: "running",
					costTotal: 0.5,
					mayExcludeExternalCost: false,
					unlandedFileCount: 0,
					members: [{ name: "api", colorIndex: 0, state: { kind: "working" }, costTotal: 0 }],
				},
			});
			mirror.stop();
		});

		const post = (seq: number, extra: Record<string, unknown>): Post => ({ seq, at: seq * 10, ...extra }) as never;
		const message = (seq: number, author: string, to: string[], text: string) =>
			post(seq, { source: "model", author, to, intent: "inform", text });
		const serveBoard = (runtime: FakeRuntime, posts: readonly Post[]) =>
			runtime.answer("rt-work", CODING_AGENT_SWARM_BOARD_PAGE, (query) =>
				queryBoard({ posts }, query as BoardQuery),
			);
		const userEntry = (id: string, text: string) =>
			({ type: "message", entryId: id, message: { role: "user", content: text, timestamp: 1 } }) as HistoryEntry;

		it("lets a phone with the panel follow a swarm from its goal to a worker's record", async () => {
			const { mirror, request, runtime, emittedTo } = harness();
			await mirror.start();
			await request("session.list");
			const key = keyForPath(PROJECT_PATH);
			const planned = {
				...working,
				goal: "加上在线预订",
				tasks: [{ id: 1, title: "做表单", worker: "api", status: "in_progress" }],
				lastPostSeq: 2,
			} as unknown as CodingAgentSwarmView;
			runtime.answer("rt-work", CODING_AGENT_SWARM_READ_VIEW, () => planned);
			serveBoard(runtime, [
				message(1, "coordinator", ["api"], "先做表单"),
				message(2, "api", ["coordinator"], "好"),
			]);
			runtime.files.set("/sessions/api.jsonl", [userEntry("u1", "先做表单"), userEntry("u2", "继续")]);

			expect(await request("session.swarm", { detail: true }, key, "panel-phone")).toMatchObject({
				swarm: {
					phase: "running",
					detail: { goal: "加上在线预订", tasks: [{ title: "做表单", worker: "api" }], lastPostSeq: 2 },
					members: [{ name: "api", detail: { hasRecord: true } }],
				},
			});
			expect(await request("swarm.board", { limit: 1 }, key)).toMatchObject({
				posts: [{ seq: 2, from: "api", text: "好" }],
				range: { first: 2, last: 2 },
				hasMore: true,
			});
			expect(await request("swarm.board", { beforeSeq: 2 }, key)).toMatchObject({
				posts: [{ seq: 1 }],
				hasMore: false,
			});
			expect(await request("swarm.record", { worker: "api", limit: 1 }, key)).toMatchObject({
				brief: "先做表单",
				entries: [{ kind: "user", id: "u2", text: "继续" }],
				hasMore: true,
			});
			expect(await request("swarm.record", { worker: "api", limit: 1, before: "u2" }, key)).toMatchObject({
				entries: [{ id: "u1" }],
				hasMore: false,
			});

			// A new post moves only the panel; it still sees the swarm once it has ended.
			await request("session.swarm", undefined, key, "card-phone");
			pushView(runtime, planned);
			await flush();
			emittedTo.length = 0;
			pushView(runtime, { ...planned, lastPostSeq: 3 });
			await flush();
			expect(emittedTo.map((event) => event.deviceId)).toEqual(["panel-phone"]);
			emittedTo.length = 0;
			pushView(runtime, { ...planned, phase: { kind: "ended", at: 9 } });
			await flush();
			expect(emittedTo.map((event) => [event.deviceId, event.payload])).toEqual([
				["card-phone", { swarm: null }],
				["panel-phone", { swarm: expect.objectContaining({ phase: "ended" }) }],
			]);
			mirror.stop();
		});

		it("reads an earlier swarm's view, board and records by its id", async () => {
			const { mirror, request, runtime } = harness();
			await mirror.start();
			await request("session.list");
			const key = keyForPath(PROJECT_PATH);
			const earlier = {
				...swarmView([swarmMember("docs", 0, { kind: "retired" })], { kind: "ended", at: 5 }),
				swarmId: "swarm-0",
			} as CodingAgentSwarmView;
			runtime.answer("rt-work", CODING_AGENT_SWARM_READ_VIEW, () => working);
			serveBoard(runtime, [message(1, "coordinator", ["api"], "当前这次")]);
			runtime.answer("rt-work", CODING_AGENT_SWARM_READ_EARLIER, (input) =>
				(input as { swarmId: string }).swarmId === "swarm-0"
					? { view: earlier, posts: [message(1, "coordinator", ["docs"], "上一次")] }
					: null,
			);
			runtime.files.set("/sessions/docs.jsonl", [userEntry("u1", "上一次")]);

			expect(await request("swarm.earlier", { swarmId: "swarm-0" }, key)).toMatchObject({
				swarm: { phase: "ended", members: [{ name: "docs" }] },
			});
			expect(await request("swarm.board", { swarmId: "swarm-0" }, key)).toMatchObject({
				posts: [{ text: "上一次" }],
			});
			expect(await request("swarm.record", { swarmId: "swarm-0", worker: "docs" }, key)).toMatchObject({
				brief: "上一次",
				entries: [{ id: "u1" }],
			});
			await expect(request("swarm.earlier", { swarmId: "nope" }, key)).rejects.toMatchObject({ code: "not_found" });
			await expect(request("swarm.record", { worker: "docs" }, key)).rejects.toMatchObject({ code: "not_found" });
			await expect(request("swarm.record", { worker: "../secret" }, key)).rejects.toMatchObject({
				code: "not_found",
			});
			mirror.stop();
		});

		it("pages a board past posts only the queen sees, and cuts a page to one frame", async () => {
			const { mirror, request, runtime } = harness();
			await mirror.start();
			await request("session.list");
			const key = keyForPath(PROJECT_PATH);
			runtime.answer("rt-work", CODING_AGENT_SWARM_READ_VIEW, () => working);
			serveBoard(runtime, [
				post(1, { source: "system", to: ["coordinator"], notice: { kind: "all-idle" } }),
				message(2, "api", ["coordinator"], "长".repeat(30_000)),
				message(3, "api", ["coordinator"], "长".repeat(30_000)),
			]);

			expect(await request("swarm.board", { afterSeq: 0, limit: 1 }, key)).toEqual({
				posts: [],
				range: { first: 1, last: 1 },
				hasMore: true,
			});
			// Each is 90 kB: two do not fit one frame, whichever way the board is read.
			expect(await request("swarm.board", { afterSeq: 1 }, key)).toMatchObject({
				range: { first: 2, last: 2 },
				hasMore: true,
			});
			expect(await request("swarm.board", undefined, key)).toMatchObject({
				range: { first: 3, last: 3 },
				hasMore: true,
			});
			expect(await request("swarm.board", { afterSeq: 3 }, key)).toEqual({ posts: [], range: null, hasMore: false });
			mirror.stop();
		});

		it("carries out the user's decisions and says when one more is needed", async () => {
			const { mirror, request, runtime } = harness();
			await mirror.start();
			await request("session.list");
			const key = keyForPath(PROJECT_PATH);
			const calls: unknown[] = [];
			runtime.answer("rt-work", CODING_AGENT_SWARM_END, (input) => {
				calls.push(["end", input]);
				return (input as { choice?: unknown }).choice
					? { ok: true }
					: { ok: false, error: "needs-user-choice", workers: ["api"] };
			});
			runtime.answer("rt-work", CODING_AGENT_SWARM_RESUME_AFTER_RESTART, (input) => {
				calls.push(["resume", input]);
				return { ok: true };
			});
			runtime.answer("rt-work", CODING_AGENT_SWARM_UNDO_LANDING, () => ({ ok: false, error: "/repo/a.ts changed" }));

			expect(await request("swarm.action", { kind: "end" }, key)).toEqual({ outcome: "needs_choice" });
			expect(await request("swarm.action", { kind: "end", unlanded: "land" }, key)).toEqual({ outcome: "done" });
			expect(await request("swarm.action", { kind: "end", unlanded: "discard" }, key)).toEqual({ outcome: "done" });
			expect(await request("swarm.action", { kind: "continue" }, key)).toEqual({ outcome: "done" });
			expect(calls).toEqual([
				["end", {}],
				["end", { choice: { kind: "land-all" } }],
				["end", { choice: { kind: "discard-all" } }],
				["resume", { decision: "continue" }],
			]);
			expect(await request("swarm.action", { kind: "undo_landing", landingId: "l1" }, key)).toEqual({
				outcome: "refused",
			});
			// Where the session runs no swarm there is nothing to restore.
			expect(await request("swarm.action", { kind: "restore_discard", landingId: "l1" }, key)).toEqual({
				outcome: "refused",
			});
			for (const payload of [{ kind: "explode" }, { kind: "end", unlanded: "maybe" }, { kind: "undo_landing" }]) {
				await expect(request("swarm.action", payload, key)).rejects.toMatchObject({ code: "invalid_frame" });
			}
			mirror.stop();
		});

		it("answers no swarm where the session runs none or the feature is off", async () => {
			const { mirror, request } = harness();
			await mirror.start();
			await request("session.list");
			expect(await request("session.swarm", undefined, keyForPath(PROJECT_PATH), "phone")).toEqual({ swarm: null });
			mirror.stop();
		});

		it("pushes the latest swarm only to phones that asked, once a burst of changes settles", async () => {
			const { mirror, request, runtime, emitted, emittedTo } = harness();
			await mirror.start();
			await request("session.list");
			const key = keyForPath(PROJECT_PATH);
			await request("session.open", undefined, key, "old-phone");

			// Nobody asked: a released phone app does not know the event and would drop the link.
			pushView(runtime, working);
			await flush();
			expect(emittedTo).toEqual([]);

			await request("session.swarm", undefined, key, "new-phone");
			pushView(runtime, working);
			const paused = swarmView([swarmMember("api", 0, { kind: "paused", unfinishedTurn: true })], {
				kind: "paused",
				reason: "user-stop",
				at: 3,
			});
			pushView(runtime, paused);
			await flush();
			expect(emittedTo).toEqual([
				{
					deviceId: "new-phone",
					name: "session.swarm",
					sessionId: key,
					payload: {
						swarm: {
							phase: "paused",
							pauseReason: "user-stop",
							costTotal: 0,
							mayExcludeExternalCost: false,
							unlandedFileCount: 0,
							members: [{ name: "api", colorIndex: 0, state: { kind: "paused" }, costTotal: 0 }],
						},
					},
				},
			]);
			// Never a broadcast, which the hub journals and replays for every online device.
			expect(emitted.filter((event) => event.name === "session.swarm")).toEqual([]);

			// A change the phone cannot see (posts, landings, record files) sends nothing.
			emittedTo.length = 0;
			pushView(runtime, { ...paused, lastPostSeq: 7 });
			await flush();
			expect(emittedTo).toEqual([]);

			pushView(runtime, null);
			await flush();
			expect(emittedTo).toEqual([
				{ deviceId: "new-phone", name: "session.swarm", sessionId: key, payload: { swarm: null } },
			]);

			// A phone that went offline asks again when it comes back.
			emittedTo.length = 0;
			mirror.forgetDevice("new-phone");
			pushView(runtime, working);
			await flush();
			expect(emittedTo).toEqual([]);
			mirror.stop();
		});
	});

	it("creates a session in the conversation root by default and returns its summary", async () => {
		const { mirror, request } = harness();
		await mirror.start();
		const created = (await request("session.create")) as { session: { id: string; projectName: string } };
		expect(created.session.projectName).toBe("对话");
		expect(created.session.id).toMatch(/^[0-9a-f]{24}$/);
		mirror.stop();
	});

	describe("workspaces", () => {
		const WORK = { id: "work", name: "Work", icon: { kind: "solar", value: "code" } };
		const SPACES: SharedSpaceData = {
			spaces: [
				WORK,
				{ id: "fun", name: "Fun", icon: { kind: "emoji", value: "🎮" } },
				{ id: "odd", name: "Odd", icon: { kind: "image", value: "x.png" } },
			],
			projects: { [PROJECT_CWD]: "fun" },
			conversations: { [CONVERSATION_PATH]: "work" },
		};
		type Listed = { projects: Array<Record<string, unknown>>; spaces?: unknown };

		it("sends custom workspaces and per-project spaceId, dropping icon kinds phones cannot draw", async () => {
			const { mirror, request } = harness(SPACES);
			await mirror.start();
			const listed = (await request("project.list")) as Listed;
			expect(listed.spaces).toEqual([WORK, { id: "fun", name: "Fun", icon: { kind: "emoji", value: "🎮" } }]);
			expect(listed.projects.map((project) => [project.kind, project.spaceId])).toEqual([
				["conversation", undefined],
				["project", "fun"],
			]);
			mirror.stop();
		});

		it("puts spaceId on conversation sessions by their own path and on project sessions by their project", async () => {
			const { mirror, request } = harness(SPACES);
			await mirror.start();
			const { sessions } = (await request("session.list")) as { sessions: Array<Record<string, unknown>> };
			expect(sessions.map((session) => [session.id, session.spaceId])).toEqual([
				[keyForPath(CONVERSATION_PATH), "work"],
				[keyForPath(PROJECT_PATH), "fun"],
			]);
			mirror.stop();
		});

		it("omits spaceId for main-workspace rows and for memberships to workspaces that are gone", async () => {
			const { mirror, request } = harness({
				...SPACES,
				projects: { [PROJECT_CWD]: "deleted" },
				conversations: {},
			});
			await mirror.start();
			const { sessions } = (await request("session.list")) as { sessions: Array<Record<string, unknown>> };
			expect(sessions.every((session) => !("spaceId" in session))).toBe(true);
			const listed = (await request("project.list")) as Listed;
			expect(listed.projects.every((project) => !("spaceId" in project))).toBe(true);
			mirror.stop();
		});

		it("creates a project in the chosen workspace, where a session can start at once", async () => {
			const { mirror, request } = harness(SPACES);
			await mirror.start();
			const project = { cwd: "/code/demo", name: "demo", kind: "project", sessionCount: 0, spaceId: "work" };
			expect(await request("project.create", { name: "demo", spaceId: "work" })).toEqual({
				status: "created",
				project,
			});
			expect(((await request("project.list")) as Listed).projects).toContainEqual(project);
			const { session } = (await request("session.create", { projectCwd: "/code/demo" })) as {
				session: { projectName: string };
			};
			expect(session.projectName).toBe("demo");
			mirror.stop();
		});

		it("leaves a project in main when its workspace is unknown or filing it fails", async () => {
			for (const [options, spaceId] of [
				[{}, "gone"],
				[{ failAssign: true }, "work"],
			] as const) {
				const { mirror, request } = harness(SPACES, options);
				await mirror.start();
				const created = (await request("project.create", { name: "demo", spaceId })) as { project: object };
				expect(created).toMatchObject({ status: "created", project: { cwd: "/code/demo" } });
				expect(created.project).not.toHaveProperty("spaceId");
				mirror.stop();
			}
		});

		it("says when the name is taken, and refuses a request without one", async () => {
			const { mirror, request } = harness(SPACES);
			await mirror.start();
			expect(await request("project.create", { name: "project" })).toEqual({ status: "exists" });
			await expect(request("project.create", {})).rejects.toMatchObject({ code: "invalid_frame" });
			mirror.stop();
		});

		it("files a new conversation under the chosen workspace and reports it in the summary", async () => {
			const { mirror, request, assigned } = harness(SPACES);
			await mirror.start();
			const created = (await request("session.create", { spaceId: "work" })) as {
				session: { projectName: string; spaceId?: string };
			};
			expect(assigned).toEqual([{ path: `${CONVERSATION_CWD}/.vetta/sessions/new.jsonl`, spaceId: "work" }]);
			expect(created.session).toMatchObject({ projectName: "对话", spaceId: "work" });
			mirror.stop();
		});

		it("ignores main, unknown ids, and projects when creating a session", async () => {
			const { mirror, request, assigned } = harness(SPACES);
			await mirror.start();
			await request("session.create", { spaceId: "main" });
			await request("session.create", { spaceId: "nope" });
			await request("session.create", { spaceId: 7 });
			await request("session.create", { projectCwd: PROJECT_CWD, spaceId: "work" });
			await request("session.create");
			expect(assigned).toEqual([]);
			mirror.stop();
		});

		it("still creates the session when filing it fails", async () => {
			const { mirror, request } = harness(SPACES);
			await mirror.start();
			(
				mirror as unknown as { options: { spaces: { assignConversation: () => Promise<void> } } }
			).options.spaces.assignConversation = async () => {
				throw new Error("disk full");
			};
			const created = (await request("session.create", { spaceId: "work" })) as { session: { id: string } };
			expect(created.session.id).toMatch(/^[0-9a-f]{24}$/);
			mirror.stop();
		});

		it("refreshes the phone's list when workspaces change on the desktop", async () => {
			const { mirror, emitted, changeSpaces } = harness(SPACES);
			await mirror.start();
			changeSpaces({ ...SPACES, conversations: { [CONVERSATION_PATH]: "fun" } });
			await flush();
			const refresh = emitted.find((event) => event.name === "session.list");
			const sessions = (refresh?.payload as { sessions: Array<Record<string, unknown>> }).sessions;
			expect(sessions.find((session) => session.id === keyForPath(CONVERSATION_PATH))?.spaceId).toBe("fun");
			mirror.stop();
		});

		it("behaves exactly as before when the desktop has no custom workspaces", async () => {
			for (const spaces of [undefined, { spaces: [], projects: {}, conversations: {} }]) {
				const { mirror, request, assigned } = harness(spaces);
				await mirror.start();
				const listed = (await request("project.list")) as Listed;
				expect("spaces" in listed).toBe(false);
				expect(listed.projects.every((project) => !("spaceId" in project))).toBe(true);
				const { sessions } = (await request("session.list")) as { sessions: Array<Record<string, unknown>> };
				expect(sessions.every((session) => !("spaceId" in session))).toBe(true);
				await request("session.create", { spaceId: "work" });
				expect(assigned).toEqual([]);
				mirror.stop();
			}
		});
	});

	it("coalesces rapid toolcall_delta and tool.update events and preserves final toolcall_end / tool.end", async () => {
		const { mirror, request, runtime, emitted } = harness();
		await mirror.start();
		await request("session.list");
		const key = keyForPath(CONVERSATION_PATH);
		await request("session.open", undefined, key);
		emitted.length = 0;

		for (let i = 1; i <= 20; i += 1) {
			runtime.emit("rt-chat", {
				channel: "assistant",
				type: "toolcall_delta",
				contentIndex: 0,
				partial: {
					content: [{ type: "toolCall", id: "tc-1", name: "write", arguments: { step: i } }],
				},
			} as never);
		}
		// Leading edge sends the first chunk immediately; intermediate bursts wait for the coalesce window.
		const toolEventsBeforeEnd = emitted.filter((e) => e.name === "session.tool");
		expect(toolEventsBeforeEnd).toHaveLength(1);
		expect(toolEventsBeforeEnd[0]?.payload).toMatchObject({
			toolCallId: "tc-1",
			phase: "generating",
			args: '{"step":1}',
		});

		// toolcall_end drops the pending intermediate delta and emits the final arguments once.
		runtime.emit("rt-chat", {
			channel: "assistant",
			type: "toolcall_end",
			contentIndex: 0,
			partial: {
				content: [{ type: "toolCall", id: "tc-1", name: "write", arguments: { step: 21 } }],
			},
		} as never);
		await flush();
		const generating = emitted
			.filter((e) => e.name === "session.tool")
			.map((e) => (e.payload as { args?: string }).args);
		expect(generating).toEqual(['{"step":1}', '{"step":21}']);

		// Rapid tool.update bursts also coalesce to leading + trailing latest snapshot.
		emitted.length = 0;
		for (let i = 1; i <= 15; i += 1) {
			runtime.emit("rt-chat", {
				channel: "runtime",
				type: "tool.update",
				toolCallId: "tc-1",
				toolName: "bash",
				partialResult: `line ${i}`,
			} as never);
		}
		expect(emitted.filter((e) => e.name === "session.tool")).toHaveLength(1);
		await flush();
		const updated = emitted
			.filter((e) => e.name === "session.tool")
			.map((e) => (e.payload as { result?: string }).result);
		expect(updated).toEqual(["line 1", "line 15"]);
		mirror.stop();
	});

	it("tells the phone that a turn started on the desktop ended, then lets the session go", async () => {
		const { mirror, request, runtime, emitted } = harness();
		await mirror.start();
		await request("session.list");
		runtime.setRunning(PROJECT_PATH, "rt-work", true);
		await flush();
		runtime.emit("rt-work", { type: "session.lifecycle", phase: "agent_start" } as never);
		runtime.emit("rt-work", { channel: "assistant", type: "text_delta", contentIndex: 0, delta: "好" } as never);
		runtime.emit("rt-work", { channel: "assistant", type: "text_delta", contentIndex: 0, delta: "了" } as never);
		// RuntimeHost says the session no longer runs before it hands out `agent_end`.
		runtime.setRunning(PROJECT_PATH, "rt-work", false);
		runtime.emit("rt-work", { type: "session.lifecycle", phase: "agent_end" } as never);
		await flush();

		const sent = emitted.filter((event) => event.name !== "session.list").map((event) => event.payload);
		expect(sent).toContainEqual({ kind: "assistant_delta", text: "了" });
		expect(sent.at(-1)).toEqual({ status: "completed" });

		emitted.length = 0;
		runtime.emit("rt-work", { channel: "assistant", type: "text_delta", contentIndex: 0, delta: "late" } as never);
		await flush();
		expect(emitted.filter((event) => event.name === "session.message")).toEqual([]);
		mirror.stop();
	});

	it("stops cleanly and no longer reacts to runtime events", async () => {
		const { mirror, request, runtime, emitted } = harness();
		await mirror.start();
		await request("session.list");
		await request("session.open", undefined, keyForPath(CONVERSATION_PATH));
		mirror.stop();
		emitted.length = 0;
		runtime.emit("rt-chat", { channel: "assistant", type: "text_delta", contentIndex: 0, delta: "late" } as never);
		runtime.setRunning(PROJECT_PATH, "rt-work", true);
		await flush();
		expect(emitted).toEqual([]);
	});
});
