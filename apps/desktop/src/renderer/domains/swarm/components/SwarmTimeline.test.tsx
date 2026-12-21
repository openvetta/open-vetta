// @vitest-environment jsdom
import type { ToolCallBlock } from "@shared/store/atoms";
import { activeSessionAtom, activityPanelOpenAtom, activityPanelTabByProjectAtom } from "@shared/store/atoms";
import { EMPTY_SWARM_SESSION, swarmSessionAtom } from "@shared/store/swarm-atoms";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import type { CodingAgentSwarmView } from "@vetta/coding-agent/session-extensions";
import type { Post } from "@vetta/runtime-swarm";
import { getDefaultStore } from "jotai";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SubagentCardsScope } from "../../conversation/components/message-list/SubagentCardsScope";
import { SegmentRenderer } from "../../conversation/components/message-list/MessageBlockSegments";
import { groupBlocks, standaloneToolCallIdsOf } from "../../conversation/components/message-list/messageBlockModel";
import { ToolCallPresentation } from "../../conversation/components/message-list/ToolCallPresentation";
import { autoReply, directivePost, modelPost, swarmMember, swarmView } from "../swarm-fixtures.test-support";
import { isSwarmCardAnchor, swarmDirectExchanges } from "../swarm-timeline";
import { swarmWorkerStageAtom } from "../swarm-worker-target";
import { SwarmReplyCards } from "./SwarmReplyCards";

const navigate = vi.fn();
vi.mock("@tanstack/react-router", () => ({ useNavigate: () => navigate }));
vi.mock("react-i18next", () => ({
	useTranslation: () => ({
		t: (key: string, options?: Record<string, unknown>) => (options ? `${key} ${JSON.stringify(options)}` : key),
		i18n: { language: "en" },
	}),
}));
vi.mock("../../conversation/components/blocks/ToolCallBlock", () => ({
	ToolCallBlockView: ({ block }: { block: ToolCallBlock }) => <div data-testid="tool-call">{block.toolName}</div>,
}));
vi.mock("@shared/components/RendererMarkdownContent", () => ({
	RendererMarkdownContent: ({ text }: { text: string }) => <div data-testid="markdown">{text}</div>,
}));

const store = getDefaultStore();
const VIEW = swarmView({
	originToolCallId: "call-api-ui",
	costTotal: 1.27,
	members: [
		swarmMember("api", { colorIndex: 0, spawnedAt: 500, state: { kind: "working", retry: null },
			unlandedChanges: true,
			unlandedFileCount: 2,
		}),
		swarmMember("ui", { colorIndex: 1, spawnedAt: 900, sessionFile: "/s/ui.jsonl" }),
	],
});

function spawnCall(names: readonly string[], overrides: Partial<ToolCallBlock> = {}): ToolCallBlock {
	return {
		type: "tool_call",
		toolCallId: `call-${names.join("-")}`,
		toolName: "swarm_spawn",
		args: { workers: names.map((name) => ({ name, kind: "general", brief: "…" })) },
		status: "success",
		...overrides,
	};
}

function showSwarm(view: CodingAgentSwarmView | null, posts: readonly Post[] = []) {
	act(() => store.set(swarmSessionAtom("runtime-1"), { ...EMPTY_SWARM_SESSION, view, posts }));
}

describe("swarm card anchor", () => {
	it("is the tool call the swarm says spawned its first worker", () => {
		expect(isSwarmCardAnchor(spawnCall(["api", "ui"]), VIEW)).toBe(true);
		// A later call that added more workers, even one naming the same worker.
		expect(isSwarmCardAnchor(spawnCall(["db"]), VIEW)).toBe(false);
		expect(isSwarmCardAnchor(spawnCall(["api"]), VIEW)).toBe(false);
		expect(isSwarmCardAnchor(spawnCall(["api", "ui"]), { ...VIEW, originToolCallId: null })).toBe(false);
	});
});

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
		showSwarm(null);
	});
	afterEach(() => {
		cleanup();
		vi.restoreAllMocks();
	});

	function renderCall(block: ToolCallBlock) {
		return render(
			<SubagentCardsScope sessionId="runtime-1">
				<ToolCallPresentation block={block} />
			</SubagentCardsScope>,
		);
	}

	it("shows one live card under the call that opened the swarm, and opens the swarm tab on click", () => {
		showSwarm(VIEW);
		renderCall(spawnCall(["api", "ui"]));
		const card = screen.getByRole("button", { name: "card.open" });
		expect(document.querySelector("[data-card-summary]")?.textContent).toContain("$1.27");
		fireEvent.click(card);
		expect(store.get(activityPanelOpenAtom)).toBe(true);
		expect(store.get(activityPanelTabByProjectAtom).get("/project")).toBe("swarm");
	});

	it("shows the card in an ordinary conversation where the spawn call sits between other tool calls", () => {
		showSwarm(VIEW);
		const read: ToolCallBlock = { type: "tool_call", toolCallId: "read-1", toolName: "read", args: {}, status: "success" };
		const blocks = [read, spawnCall(["api", "ui"]), { ...read, toolCallId: "read-2" }];
		const segments = groupBlocks(blocks, new Set(), standaloneToolCallIdsOf(blocks, new Set()));

		render(
			<SubagentCardsScope sessionId="runtime-1">
				{segments.map((segment, index) => (
					<SegmentRenderer key={String(index)} segment={segment} />
				))}
			</SubagentCardsScope>,
		);

		expect(screen.getByRole("button", { name: "card.open" })).toBeTruthy();
	});

	it("says the spend may leave out external agents once a worker ran a background command", () => {
		showSwarm(VIEW);
		const plain = renderCall(spawnCall(["api", "ui"]));
		expect(screen.queryByText("card.excludesExternal")).toBeNull();
		plain.unmount();
		showSwarm({ ...VIEW, mayExcludeExternalCost: true });
		renderCall(spawnCall(["api", "ui"]));
		expect(screen.getByText("card.excludesExternal")).toBeTruthy();
	});

	it("shows no card under later spawn calls", () => {
		showSwarm(VIEW);
		const later = renderCall(spawnCall(["db"]));
		expect(screen.queryByRole("button", { name: "card.open" })).toBeNull();
		later.unmount();

		renderCall(spawnCall(["api", "ui"]));
		expect(screen.getByRole("button", { name: "card.open" })).toBeTruthy();
		showSwarm(null);
		expect(screen.queryByRole("button", { name: "card.open" })).toBeNull();
	});

	it("keeps the card after the swarm has ended, as a summary that still opens the swarm panel", () => {
		showSwarm({
			...VIEW,
			phase: { kind: "ended", at: 2_000 },
			members: VIEW.members.map((member) => ({ ...member, state: { kind: "retired" }, unlandedFileCount: 0 })),
		} as CodingAgentSwarmView);
		renderCall(spawnCall(["api", "ui"]));
		expect(screen.getByText(/summary\.ended/)).toBeTruthy();
		fireEvent.click(screen.getByRole("button", { name: "card.open" }));
		expect(store.get(activityPanelOpenAtom)).toBe(true);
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
