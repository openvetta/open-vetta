// @vitest-environment jsdom
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import {
	activeSessionAtom,
	inputValueAtom,
	pluginConversationOverrideAtom,
	pluginGrantedPermissionsAtom,
} from "@shared/store/atoms";
import {
	Conversation,
	ConversationComposer,
	ConversationMessages,
	type ConversationTarget,
	useActiveConversation,
	useConversationStatus,
} from "@vetta-org/plugin-sdk";
import { getDefaultStore, useAtom, useAtomValue } from "jotai";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { withSessionAttach } from "../../conversation/hooks/session-attach.fixture";

vi.mock("@domains/project/hooks/useProjects", () => {
	const actions = { ensureLocalSession: vi.fn(), loadSessions: vi.fn(async () => undefined) };
	return { useProjectActions: () => actions };
});
vi.mock("@domains/plugins/runtime/plugin-events", () => ({ waitForPluginHostFirstReady: async () => undefined }));
// 真正的输入框与消息流各有自己的测试；这里换成最小的替身，只看它们接到了哪个会话。
vi.mock("../../conversation/components/input-bar/DefaultInputBarConnector", () => ({
	DefaultInputBarConnector: ({ onSend }: { onSend: () => Promise<void> }) => {
		const [draft, setDraft] = useAtom(inputValueAtom);
		return (
			<form
				onSubmit={(event) => {
					event.preventDefault();
					void onSend();
				}}
			>
				<input aria-label="message" value={draft} onChange={(event) => setDraft(event.target.value)} />
			</form>
		);
	},
}));
vi.mock("../../conversation/session-conversation/SessionConversation", () => ({
	SessionConversation: () => <div role="log">{useAtomValue(activeSessionAtom)?.sessionPath}</div>,
}));

import { installPluginHostBridge } from "./plugin-host-bridge";
import { PluginI18nBoundary } from "./plugin-i18n";

const session = withSessionAttach({
	create: vi.fn(async ({ sessionPath, cwd }: { sessionPath: string; cwd: string }) => {
		if (sessionPath === "/s/gone") throw new Error("session is gone");
		return { sessionId: `rt:${sessionPath}`, sessionPath, cwd };
	}),
	getState: vi.fn(async () => ({
		activeToolNames: [],
		contextPercent: 0,
		contextTokens: 0,
		contextWindow: 100,
		executionMode: "sandbox",
		scenario: "project",
		isStreaming: false,
	})),
	getQueueState: vi.fn(async () => ({ entries: [], paused: false })),
	getFullHistory: vi.fn(async () => []),
	clearTodos: vi.fn(),
	prompt: vi.fn(async (_runtimeId: string, _request: { text: string }) => ({ status: "completed" })),
	abort: vi.fn(async () => undefined),
	subscribe: vi.fn(async () => () => undefined),
});

function Status() {
	const { phase, error } = useConversationStatus();
	const { sessionPath } = useActiveConversation();
	return <output>{JSON.stringify({ phase, error, session: sessionPath })}</output>;
}
const status = () => JSON.parse(screen.getByRole("status").textContent!);

function PluginPage({ session: target }: { readonly session?: ConversationTarget | null }) {
	return (
		<PluginI18nBoundary pluginId="demo">
			<Conversation session={target}>
				<Status />
				<ConversationMessages />
				<ConversationComposer />
			</Conversation>
		</PluginI18nBoundary>
	);
}

const main = getDefaultStore();

beforeEach(() => {
	vi.clearAllMocks();
	const off = () => () => undefined;
	Object.defineProperty(window, "vetta", {
		configurable: true,
		value: {
			session,
			config: { get: async () => ({}) },
			plugins: new Proxy({}, { get: () => off }),
		},
	});
	installPluginHostBridge();
	main.set(pluginGrantedPermissionsAtom, { demo: ["conversation.embed"] });
	main.set(pluginConversationOverrideAtom, null);
	main.set(activeSessionAtom, { cwd: "/main", sessionPath: "/s/main", runtimeId: "rt:main" });
	main.set(inputValueAtom, "main draft");
});
afterEach(cleanup);

describe("a conversation embedded in plugin UI", () => {
	it("shows and sends to the session the plugin names, leaving the open conversation alone", async () => {
		render(<PluginPage session={{ cwd: "/work", sessionPath: "/s/a" }} />);
		await waitFor(() => expect(status()).toEqual({ phase: "ready", session: "/s/a" }));
		expect(screen.getByRole("log").textContent).toBe("/s/a");

		await userEvent.type(screen.getByLabelText("message"), "hello{Enter}");
		await waitFor(() =>
			expect(session.prompt.mock.calls.map(([id, request]) => [id, request.text])).toEqual([["rt:/s/a", "hello"]]),
		);
		expect(main.get(activeSessionAtom)?.sessionPath).toBe("/s/main");
		expect(main.get(inputValueAtom)).toBe("main draft");
	});

	it("follows the open conversation when no session is given", async () => {
		render(<PluginPage />);
		await waitFor(() => expect(status()).toEqual({ phase: "ready", session: "/s/main" }));
		main.set(activeSessionAtom, { cwd: "/main", sessionPath: "/s/next", runtimeId: "rt:next" });
		await waitFor(() => expect(status()).toEqual({ phase: "ready", session: "/s/next" }));
	});

	it("shows neither messages nor input while there is no session", async () => {
		const page = render(<PluginPage session={null} />);
		await waitFor(() => expect(status().phase).toBe("none"));
		expect(screen.queryByRole("log")).toBeNull();
		expect(screen.queryByLabelText("message")).toBeNull();

		// 团队会话打开时，activeSessionAtom 里还是之前那个会话，不能拿来显示。
		main.set(pluginConversationOverrideAtom, { id: "team", cwd: "/team" });
		page.rerender(<PluginPage />);
		expect(status().phase).toBe("none");
	});

	it("says why a session cannot be opened and offers no input for it", async () => {
		vi.spyOn(console, "error").mockImplementation(() => undefined);
		render(<PluginPage session={{ cwd: "/work", sessionPath: "/s/gone" }} />);
		await waitFor(() => expect(status()).toMatchObject({ phase: "failed", error: "session is gone" }));
		expect(screen.getByRole("alert").textContent).toContain("session is gone");
		expect(screen.queryByLabelText("message")).toBeNull();
	});

	it("shows nothing of the conversation to a plugin without the permission", async () => {
		vi.spyOn(console, "error").mockImplementation(() => undefined);
		main.set(pluginGrantedPermissionsAtom, { demo: [], other: ["conversation.embed"] });
		render(<PluginPage session={{ cwd: "/work", sessionPath: "/s/a" }} />);
		await waitFor(() => expect(status().phase).toBe("failed"));
		expect(status().error).toContain("conversation.embed");
		expect(screen.queryByRole("log")).toBeNull();
		expect(session.create.mock.calls).toEqual([]);
	});
});
