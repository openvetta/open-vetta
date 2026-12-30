// @vitest-environment jsdom
import { activeSessionAtom, chatMessagesAtom, pendingSessionSendAtom } from "@shared/store/atoms";
import type { ActiveSession, ChatConversationItem } from "@shared/store/atoms";
import { pendingInteractionPathsAtom } from "@shared/store/pending-interactions-atoms";
import {
	selectStandaloneActivityTabAtom,
	standaloneActivityByScopeAtom,
	standaloneActivityHostAtom,
} from "@shared/store/standalone-activity-atoms";
import { act, cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createStore, Provider } from "jotai";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("react-i18next", () => {
	const t = (key: string) => key;
	return { useTranslation: () => ({ t }), initReactI18next: { type: "3rdParty", init: () => undefined } };
});

import { ChatDock } from "./ChatDock";

function setup() {
	const store = createStore();
	store.set(standaloneActivityHostAtom, {
		scope: "session-a",
		workspaceId: "/work",
		tabs: [
			{ key: "file", label: "Files" },
			{ key: "browser", label: "Browser" },
		],
		offBar: [],
	});
	store.set(
		standaloneActivityByScopeAtom,
		new Map([["session-a", { enabled: true, keys: ["file" as const, "browser" as const], active: null }]]),
	);
	store.set(activeSessionAtom, { runtimeId: "r1", sessionPath: "/s/a.jsonl", cwd: "/work" } as unknown as ActiveSession);
	render(
		<Provider store={store}>
			<ChatDock feed={<p>messages</p>} composer={<textarea aria-label="draft" />} />
		</Provider>,
	);
	const show = (key: "file" | "browser" | null) => act(() => store.set(selectStandaloneActivityTabAtom, key));
	return { store, show, user: userEvent.setup() };
}

const feedInert = () => screen.getByText("messages").parentElement?.hasAttribute("inert");
const composerHidden = () => screen.getByLabelText("draft").parentElement?.classList.contains("hidden");

beforeEach(() => localStorage.clear());
afterEach(cleanup);

describe("ChatDock", () => {
	it("keeps the same input and draft when moving between the chat and a panel", async () => {
		const { show, user } = setup();
		const input = screen.getByLabelText("draft") as HTMLTextAreaElement;
		expect(screen.queryByRole("button")).toBeNull();
		expect(feedInert()).toBe(false);
		await user.type(input, "half a thought");

		show("file");
		expect(screen.getByLabelText("draft")).toBe(input);
		expect(input.value).toBe("half a thought");
		expect(composerHidden()).toBe(false);
		expect(feedInert()).toBe(true);

		show(null);
		expect(screen.getByLabelText("draft")).toBe(input);
		expect(feedInert()).toBe(false);
	});

	it("shows and hides the conversation over the panel", async () => {
		const { show, user } = setup();
		show("file");
		await user.click(screen.getByTitle("chatDock.expand"));
		expect(feedInert()).toBe(false);
		await user.click(screen.getByTitle("chatDock.collapse"));
		expect(feedInert()).toBe(true);
	});

	it("remembers being minimized per panel, but comes back when the agent needs an answer", async () => {
		const { store, show, user } = setup();
		show("file");
		await user.click(screen.getByRole("button", { name: "chatDock.minimize" }));
		expect(composerHidden()).toBe(true);
		show("browser");
		expect(composerHidden()).toBe(false);
		show("file");
		expect(composerHidden()).toBe(true);

		act(() => store.set(pendingInteractionPathsAtom, new Map([["/s/a.jsonl", 1]])));
		expect(composerHidden()).toBe(false);
		act(() => store.set(pendingInteractionPathsAtom, new Map()));
		expect(composerHidden()).toBe(true);
		await user.click(screen.getByTitle("chatDock.restore"));
		expect(composerHidden()).toBe(false);
	});

	it("says what the agent is doing while it works", () => {
		const { store, show } = setup();
		show("file");
		expect(screen.getByTitle("chatDock.expand").textContent).toBe("chatDock.title");
		const reply = (blocks: unknown[]) =>
			act(() =>
				store.set(chatMessagesAtom, [{ kind: "agent", id: "a1", blocks } as unknown as ChatConversationItem]),
			);
		act(() => store.set(pendingSessionSendAtom, { messageId: "m", interactionId: "i" }));
		expect(screen.getByTitle("chatDock.expand").textContent).toBe("messageList.progressGroup.thinking");
		const tool = {
			type: "tool_call",
			toolCallId: "c1",
			toolName: "edit",
			args: { description: "Tighten button spacing" },
			status: "pending",
		};
		reply([tool]);
		expect(screen.getByTitle("chatDock.expand").textContent).toBe("Tighten button spacing");
		reply([{ ...tool, status: "success" }, { type: "text", text: "Done" }]);
		expect(screen.getByTitle("chatDock.expand").textContent).toBe("chatDock.replying");
	});
});
