// @vitest-environment jsdom
import { usePickedSwarm } from "@domains/swarm/swarm-hooks";
import { swarmView } from "@domains/swarm/swarm-fixtures.test-support";
import { activeSessionAtom, activityPanelOpenAtom, activityPanelTabByProjectAtom } from "@shared/store/atoms";
import type { ChatConversationItem } from "@shared/store/chat-atoms";
import { EMPTY_SWARM_SESSION, swarmSessionAtom } from "@shared/store/swarm-atoms";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { atom, getDefaultStore, useAtomValue } from "jotai";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { ConversationExtensionRegistry, ConversationRowDecorations } from "../conversation-view/extensions";
import { ConversationFeedContext, createConversationFeed } from "../conversation-view/feed";
import { SwarmRecordsExtension } from "./session-extensions";

vi.mock("react-i18next", async (importOriginal) => ({
	...(await importOriginal<typeof import("react-i18next")>()),
	useTranslation: () => ({ t: (key: string) => key, i18n: { language: "en" } }),
}));

const store = getDefaultStore();
const said = (kind: "user" | "agent", id: string, timestamp: number) =>
	({ kind, id, timestamp, text: id, blocks: [] }) as unknown as ChatConversationItem;
const itemsAtom = atom<readonly ChatConversationItem[]>([]);
const feed = createConversationFeed({
	key: "/s/main.jsonl",
	items: itemsAtom,
	workspace: { id: "/project", cwd: "/project", runtimeIds: [] },
	capabilities: { subagentRuntimeId: "runtime-1" },
});

function Rows() {
	const [picked] = usePickedSwarm("runtime-1", "swarm-1");
	return (
		<>
			{useAtomValue(itemsAtom).map((message) => (
				<div key={message.id} data-testid={message.id}>
					<ConversationRowDecorations message={message}>{null}</ConversationRowDecorations>
				</div>
			))}
			<output>{picked ?? "newest"}</output>
		</>
	);
}

const recordsUnder = (id: string) =>
	[...screen.getByTestId(id).querySelectorAll("[data-swarm-record]")].map((row) => row.getAttribute("data-swarm-record"));

beforeEach(() => {
	store.set(activeSessionAtom, { runtimeId: "runtime-1", cwd: "/project", sessionPath: "/s/main.jsonl" } as never);
	store.set(activityPanelOpenAtom, false);
	store.set(activityPanelTabByProjectAtom, new Map());
	store.set(itemsAtom, [said("user", "u1", 1), said("agent", "a1", 2), said("user", "u2", 20), said("agent", "a2", 21)]);
	store.set(swarmSessionAtom("runtime-1"), {
		...EMPTY_SWARM_SESSION,
		view: swarmView({
			goal: "Second goal",
			phase: { kind: "ended", at: 30 },
			earlierSwarms: [
				{ swarmId: "swarm-0", startedAt: 3, endedAt: 10, goal: "First goal", tasks: [], workerCount: 2 },
			],
		}),
	});
	render(
		<ConversationFeedContext.Provider value={feed}>
			<ConversationExtensionRegistry>
				<Rows />
				<SwarmRecordsExtension />
			</ConversationExtensionRegistry>
		</ConversationFeedContext.Provider>,
	);
});
afterEach(cleanup);

it("leaves each ended swarm under its own turn while the conversation goes on", () => {
	expect(recordsUnder("a1")).toEqual(["swarm-0"]);
	expect(recordsUnder("a2")).toEqual(["swarm-1"]);
	act(() => store.set(itemsAtom, (items) => [...items, said("user", "u3", 40), said("agent", "a3", 41)]));
	expect(recordsUnder("a2")).toEqual(["swarm-1"]);
	expect(recordsUnder("a3")).toEqual([]);
});

it("opens the panel on the swarm that was clicked", () => {
	fireEvent.click(screen.getByRole("button", { name: /First goal/ }));
	expect(store.get(activityPanelOpenAtom)).toBe(true);
	expect(store.get(activityPanelTabByProjectAtom).get("/project")).toBe("swarm");
	expect(screen.getByRole("status").textContent).toBe("swarm-0");
	fireEvent.click(screen.getByRole("button", { name: /Second goal/ }));
	expect(screen.getByRole("status").textContent).toBe("newest");
});
