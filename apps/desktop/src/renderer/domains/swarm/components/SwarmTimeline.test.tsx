// @vitest-environment jsdom
import { activeSessionAtom, activityPanelOpenAtom, activityPanelTabByProjectAtom } from "@shared/store/atoms";
import { type ChatConversationItem, chatMessagesAtom } from "@shared/store/chat-atoms";
import { EMPTY_SWARM_SESSION, swarmSessionAtom } from "@shared/store/swarm-atoms";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import type { CodingAgentSwarmView } from "@vetta/coding-agent/session-extensions";
import type { Post } from "@vetta/runtime-swarm";
import { getDefaultStore } from "jotai";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { autoReply, directivePost, modelPost, swarmMember, swarmView } from "../swarm-fixtures.test-support";
import { swarmDirectExchanges } from "../swarm-timeline";
import { swarmWorkerStageAtom } from "../swarm-worker-target";
import { SwarmReplyCards } from "./SwarmReplyCards";
import { SwarmTurnCard } from "./SwarmTurnCard";

const navigate = vi.fn();
vi.mock("@tanstack/react-router", () => ({ useNavigate: () => navigate }));
vi.mock("react-i18next", () => ({
	useTranslation: () => ({
		t: (key: string, options?: Record<string, unknown>) => (options ? `${key} ${JSON.stringify(options)}` : key),
		i18n: { language: "en" },
	}),
}));
vi.mock("@shared/components/RendererMarkdownContent", () => ({
	RendererMarkdownContent: ({ text }: { text: string }) => <div data-testid="markdown">{text}</div>,
}));

const store = getDefaultStore();
const VIEW = swarmView({
	costTotal: 1.27,
	members: [
		swarmMember("api", { colorIndex: 0, spawnedAt: 500, state: { kind: "working", retry: null },
			unlandedChanges: true,
			unlandedFileCount: 2,
		}),
		swarmMember("ui", { colorIndex: 1, spawnedAt: 900, sessionFile: "/s/ui.jsonl" }),
	],
});

function showSwarm(view: CodingAgentSwarmView | null, posts: readonly Post[] = []) {
	act(() => store.set(swarmSessionAtom("runtime-1"), { ...EMPTY_SWARM_SESSION, view, posts }));
}

describe("direct exchanges", () => {
	it("pairs each reply to the user with what the user told that worker", () => {
		const exchanges = swarmDirectExchanges([
			directivePost(1, "api", "check the migration"),
			modelPost(2, "api", ["coordinator"], "inform", "on it"),
			directivePost(3, "api", "and the seed data"),
			autoReply(4, "api", ["user"], "Both are fine."),
			autoReply(5, "ui", ["coordinator"], "done"),
			directivePost(6, "ui", "use the new tokens"),
		]);
		expect(exchanges).toEqual([
			{ key: 4, worker: "api", instruction: "check the migration / and the seed data", reply: "Both are fine." },
			{ key: 6, worker: "ui", instruction: "use the new tokens", reply: null },
		]);
	});
});

describe("swarm in the conversation timeline", () => {
	beforeEach(() => {
		vi.clearAllMocks();
		vi.spyOn(document, "hasFocus").mockReturnValue(true);
		store.set(activityPanelOpenAtom, false);
		store.set(activityPanelTabByProjectAtom, new Map());
		store.set(activeSessionAtom, { runtimeId: "runtime-1", cwd: "/project", sessionPath: "/s/main.jsonl" } as never);
		store.set(chatMessagesAtom, []);
		showSwarm(null);
	});
	afterEach(() => {
		cleanup();
		vi.restoreAllMocks();
	});

	const card = () => screen.queryByRole("button", { name: /card\.open/ });
	const userSaid = (timestamp: number) =>
		act(() =>
			store.set(chatMessagesAtom, [
				{ kind: "user", id: "u", role: "user", deliveryPhase: "completed", text: "go", timestamp },
			] as ChatConversationItem[]),
		);

	it("shows the swarm's goal and progress at the end of the conversation, and opens the swarm tab on click", () => {
		showSwarm({
			...VIEW,
			goal: "Ship avatars",
			tasks: [
				{ id: 1, title: "API", worker: null, status: "done" },
				{ id: 2, title: "UI", worker: null, status: "pending" },
			],
		});
		render(<SwarmTurnCard sessionId="runtime-1" />);
		expect(screen.getByText("Ship avatars")).toBeTruthy();
		expect(document.querySelector("[data-card-progress]")?.textContent).toBe('overview.done {"done":1,"total":2}');
		expect(document.querySelector("[data-card-summary]")?.textContent).toContain("$1.27");
		fireEvent.click(card() as HTMLElement);
		expect(store.get(activityPanelOpenAtom)).toBe(true);
		expect(store.get(activityPanelTabByProjectAtom).get("/project")).toBe("swarm");
	});

	it("says the spend may leave out external agents once a worker ran a background command", () => {
		showSwarm(VIEW);
		render(<SwarmTurnCard sessionId="runtime-1" />);
		expect(screen.queryByText(/card\.excludesExternal/)).toBeNull();
		showSwarm({ ...VIEW, mayExcludeExternalCost: true });
		expect(screen.getByText(/card\.excludesExternal/)).toBeTruthy();
	});

	it("stays while the swarm runs, closes the turn it ended in, and goes once the user moves on", () => {
		render(<SwarmTurnCard sessionId="runtime-1" />);
		expect(card()).toBeNull();
		showSwarm(VIEW);
		userSaid(3_000);
		expect(card()).not.toBeNull();
		showSwarm({
			...VIEW,
			phase: { kind: "ended", at: 4_000 },
			members: VIEW.members.map((member) => ({ ...member, state: { kind: "retired" }, unlandedFileCount: 0 })),
		} as CodingAgentSwarmView);
		expect(screen.getByText(/summary\.ended/)).toBeTruthy();
		userSaid(5_000);
		expect(card()).toBeNull();
	});

	it("shows no reply cards once the swarm has ended", () => {
		showSwarm({ ...VIEW, phase: { kind: "ended", at: 2_000 } }, [
			directivePost(1, "api", "check the migration"),
			autoReply(2, "api", ["user"], "The migration is safe."),
		]);
		const { container } = render(<SwarmReplyCards />);
		expect(container.textContent).toBe("");
	});

	it("shows a worker's answer to the user as an @worker reply card, and nothing for replies to the coordinator", () => {
		showSwarm(VIEW, [
			directivePost(1, "api", "check the migration"),
			autoReply(2, "api", ["user"], "The migration is safe."),
			autoReply(3, "ui", ["coordinator"], "Tokens updated."),
			directivePost(4, "ui", "use the new tokens"),
		]);
		render(<SwarmReplyCards />);
		expect(screen.getByText('reply.title {"name":"@api"}')).toBeTruthy();
		expect(screen.getByText("reply.instruction check the migration")).toBeTruthy();
		expect(screen.getByTestId("markdown").textContent).toBe("The migration is safe.");
		expect(screen.queryByText("Tokens updated.")).toBeNull();
		// Sent, not answered yet.
		expect(screen.getByText('reply.pendingTitle {"name":"@ui"}')).toBeTruthy();
		expect(screen.getByText("reply.pending")).toBeTruthy();

		fireEvent.click(screen.getAllByRole("button", { name: "reply.openRecord" })[1] as HTMLElement);
		expect(store.get(swarmWorkerStageAtom)).toEqual({ sessionId: "runtime-1", worker: "ui" });
		expect(navigate.mock.calls).toEqual([]);
	});
});
