// @vitest-environment jsdom
import {
	activeSessionAtom,
	chatMessagesAtom,
	inputValueAtom,
	isStreamingAtom,
	loadSessionInputDraft,
	selectedModelAtom,
} from "@shared/store/atoms";
import type { SessionEvent } from "@vetta/runtime-core";
import { act, cleanup, render, screen, waitFor } from "@testing-library/react";
import { getDefaultStore, useAtom, useAtomValue } from "jotai";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { withSessionAttach } from "../hooks/session-attach.fixture";

vi.mock("@domains/project/hooks/useProjects", () => {
	const actions = { ensureLocalSession: vi.fn(), loadSessions: vi.fn(async () => undefined) };
	return { useProjectActions: () => actions };
});
vi.mock("@domains/plugins/runtime/plugin-events", () => ({ waitForPluginHostFirstReady: async () => undefined }));
vi.mock("@shared/i18n", () => ({ i18n: { t: (key: string) => key } }));
vi.mock("@shared/lib/app-monitor-events", () => ({
	BUILTIN_KNOWLEDGE_RETRIEVAL_ACTION_ID: "builtin:knowledge-retrieval",
	recordInputActionsUsed: vi.fn(),
	recordInputContextUsed: vi.fn(),
}));

import { ConversationScope, useScopedConversation } from "./ConversationScope";

const handlers = new Map<string, (event: SessionEvent) => void>();
const unsubscribed: string[] = [];
let gate: Promise<void> = Promise.resolve();

const session = withSessionAttach({
	create: vi.fn(async ({ sessionPath, cwd }: { sessionPath: string; cwd: string }) => {
		await gate;
		if (sessionPath === "/s/gone") throw new Error("session is gone");
		return { sessionId: `rt:${sessionPath}`, sessionPath, cwd };
	}),
	getState: vi.fn(async (runtimeId: string) => ({
		activeToolNames: [],
		contextPercent: 0,
		contextTokens: 0,
		contextWindow: 100,
		executionMode: "sandbox",
		scenario: "project",
		isStreaming: false,
		model: { provider: "p", id: `model-of-${runtimeId}`, input: ["text"] },
	})),
	getQueueState: vi.fn(async () => ({ entries: [], paused: false })),
	getFullHistory: vi.fn(async () => []),
	clearTodos: vi.fn(),
	prompt: vi.fn(async (_runtimeId: string, _request: { text: string }) => ({ status: "completed" })),
	abort: vi.fn(async () => undefined),
	subscribe: vi.fn(async (runtimeId: string, handler: (event: unknown) => void) => {
		handlers.set(runtimeId, handler as (event: SessionEvent) => void);
		return () => void unsubscribed.push(runtimeId);
	}),
});

function Probe({ name }: { readonly name: string }) {
	const { status, sendMessage, abortMessage } = useScopedConversation();
	const [draft, setDraft] = useAtom(inputValueAtom);
	const messages = useAtomValue(chatMessagesAtom);
	return (
		<section aria-label={name}>
			<output>
				{JSON.stringify({
					status: status.kind,
					session: useAtomValue(activeSessionAtom)?.sessionPath ?? null,
					model: useAtomValue(selectedModelAtom),
					streaming: useAtomValue(isStreamingAtom),
					texts: messages.map((message) => ("text" in message ? message.text : message.kind)),
				})}
			</output>
			<input aria-label={`${name} draft`} value={draft} onChange={(event) => setDraft(event.target.value)} />
			<button type="button" onClick={() => void sendMessage()}>{`${name} send`}</button>
			<button type="button" onClick={() => void abortMessage()}>{`${name} stop`}</button>
		</section>
	);
}

/** 真正发给 Runtime 的消息：[会话, 正文]。 */
const sent = () => session.prompt.mock.calls.map(([runtimeId, request]) => [runtimeId, request.text]);
const read = (name: string) => JSON.parse(screen.getByLabelText(name).querySelector("output")!.textContent!);
const draftOf = (name: string) => screen.getByLabelText(`${name} draft`) as HTMLInputElement;
const click = (name: string) => act(async () => screen.getByRole("button", { name }).click());
async function type(name: string, text: string) {
	const { default: userEvent } = await import("@testing-library/user-event");
	await userEvent.type(draftOf(name), text);
}

function Panel({ name, path }: { readonly name: string; readonly path: string }) {
	return (
		<ConversationScope session={{ cwd: "/work", sessionPath: path }}>
			<Probe name={name} />
		</ConversationScope>
	);
}

beforeEach(() => {
	vi.clearAllMocks();
	handlers.clear();
	unsubscribed.length = 0;
	gate = Promise.resolve();
	Object.defineProperty(window, "vetta", {
		configurable: true,
		value: { session, config: { get: async () => ({}) } },
	});
	const main = getDefaultStore();
	main.set(activeSessionAtom, { cwd: "/main", sessionPath: "/s/main", runtimeId: "rt:main" });
	main.set(inputValueAtom, "main draft");
	main.set(chatMessagesAtom, []);
});
afterEach(cleanup);

describe("ConversationScope", () => {
	it("keeps each conversation's session, draft and replies apart from the others and the main one", async () => {
		render(
			<>
				<Panel name="left" path="/s/a" />
				<Panel name="right" path="/s/b" />
			</>,
		);
		await waitFor(() => expect([read("left").status, read("right").status]).toEqual(["ready", "ready"]));
		expect(read("left")).toMatchObject({ session: "/s/a", model: "p/model-of-rt:/s/a" });
		expect(read("right")).toMatchObject({ session: "/s/b", model: "p/model-of-rt:/s/b" });

		await type("left", "hello a");
		expect(draftOf("right").value).toBe("");
		let finish = (_: { status: string }): void => undefined;
		session.prompt.mockImplementationOnce(() => new Promise((resolve) => (finish = resolve)));
		await click("left send");
		await waitFor(() => expect(sent()).toEqual([["rt:/s/a", "hello a"]]));
		expect(draftOf("left").value).toBe("");
		expect(read("left")).toMatchObject({ streaming: true, texts: ["hello a"] });
		expect(read("right")).toMatchObject({ streaming: false, texts: [] });

		await click("left stop");
		expect(session.abort.mock.calls).toEqual([["rt:/s/a"]]);
		await act(async () => finish({ status: "completed" }));

		const main = getDefaultStore();
		expect(main.get(activeSessionAtom)?.sessionPath).toBe("/s/main");
		expect(main.get(inputValueAtom)).toBe("main draft");
		expect(main.get(chatMessagesAtom)).toEqual([]);
		expect(main.get(isStreamingAtom)).toBe(false);
	});

	it("routes live events only to the conversation they belong to", async () => {
		render(
			<>
				<Panel name="left" path="/s/a" />
				<Panel name="right" path="/s/b" />
			</>,
		);
		await waitFor(() => expect(handlers.size).toBe(2));
		await waitFor(() => expect(read("right").status).toBe("ready"));
		act(() =>
			handlers.get("rt:/s/b")!({
				schemaVersion: 1,
				channel: "runtime",
				type: "conversation.turn.started",
				sessionId: "rt:/s/b",
				turnId: "t1",
				eventId: "e1",
				timestamp: 1,
				source: "runtime-core",
			} as unknown as SessionEvent),
		);
		expect(read("right").streaming).toBe(true);
		expect(read("left").streaming).toBe(false);
		expect(getDefaultStore().get(isStreamingAtom)).toBe(false);
	});

	it("accepts a message while the session is still opening and sends it once it is ready", async () => {
		let release = (): void => undefined;
		gate = new Promise((resolve) => (release = resolve));
		render(<Panel name="left" path="/s/a" />);
		await type("left", "early");
		await click("left send");
		expect(read("left")).toMatchObject({ status: "opening", texts: ["early"] });
		expect(sent()).toEqual([]);
		await act(async () => release());
		await waitFor(() => expect(sent()).toEqual([["rt:/s/a", "early"]]));
	});

	it("saves the draft and stops listening when removed, and restores it when shown again", async () => {
		const first = render(<Panel name="left" path="/s/a" />);
		await waitFor(() => expect(read("left").status).toBe("ready"));
		await type("left", "unfinished");
		first.unmount();
		expect(unsubscribed).toEqual(["rt:/s/a"]);
		expect(loadSessionInputDraft("/s/a").text).toBe("unfinished");
		render(<Panel name="left" path="/s/a" />);
		expect(draftOf("left").value).toBe("unfinished");
	});

	it("reports a session that cannot be opened and gives an early message back", async () => {
		vi.spyOn(console, "error").mockImplementation(() => undefined);
		let release = (): void => undefined;
		gate = new Promise((resolve) => (release = resolve));
		render(<Panel name="left" path="/s/gone" />);
		await type("left", "keep me");
		await click("left send");
		await act(async () => release());
		await waitFor(() => expect(read("left").status).toBe("failed"));
		await waitFor(() => expect(draftOf("left").value).toBe("keep me"));
		expect(sent()).toEqual([]);
	});
});
