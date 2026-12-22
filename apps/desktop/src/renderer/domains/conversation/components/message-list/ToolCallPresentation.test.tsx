// @vitest-environment jsdom
import { fireEvent, render, screen } from "@testing-library/react";
import { createStore, Provider } from "jotai";
import { subagentsForSessionAtom } from "@shared/store/subagents-atoms";
import type { ToolCallBlock } from "@shared/store/atoms";
import { describe, expect, it, vi } from "vitest";

vi.mock("../blocks/ToolCallBlock", () => ({
	ToolCallBlockView: ({ block }: { block: ToolCallBlock }) => (
		<div data-testid="tool-call">{block.toolName}</div>
	),
}));

import { ToolCallPresentation } from "./ToolCallPresentation";
import { SubagentCardsScope } from "./SubagentCardsScope";

const navigations: unknown[] = [];
vi.mock("@tanstack/react-router", () => ({
	useNavigate: () => (target: unknown) => {
		navigations.push(target);
	},
}));

describe("ToolCallPresentation", () => {
	it("shows the child under its initiating tool call and opens its transcript", () => {
		const store = createStore();
		store.set(subagentsForSessionAtom("parent"), [{
			id: "child", taskName: "inspect", path: "/root/inspect", agentType: "explorer", status: "running",
			task: "inspect", parentSessionId: "parent", originToolCallId: "spawn-call",
			sessionFile: "/tmp/child.jsonl", startedAt: 1, generation: 0,
		}]);
		render(<Provider store={store}><SubagentCardsScope sessionId="parent"><ToolCallPresentation block={{ type: "tool_call", toolCallId: "spawn-call", toolName: "spawn_agent", args: {}, status: "success" }} /></SubagentCardsScope></Provider>);
		fireEvent.click(screen.getByTestId("subagent-reply-card").querySelector("button") as HTMLButtonElement);
		expect(navigations).toEqual([{ to: "/viewer/$path", params: { path: encodeURIComponent("/tmp/child.jsonl") }, search: { origin: "subagent", title: "inspect" } }]);
	});

	it("shows queued children before their transcript exists", () => {
		const store = createStore();
		store.set(subagentsForSessionAtom("parent"), [{
			id: "pending", taskName: "review", path: "/root/review", agentType: "general", status: "queued",
			task: "review", parentSessionId: "parent", originToolCallId: "spawn-call", startedAt: 1, generation: 0,
		}]);
		render(<Provider store={store}><SubagentCardsScope sessionId="parent"><ToolCallPresentation block={{ type: "tool_call", toolCallId: "spawn-call", toolName: "spawn_agent", args: {}, status: "success" }} /></SubagentCardsScope></Provider>);
		expect(screen.getByTestId("subagent-reply-card").querySelector("button")?.disabled).toBe(true);
	});
});
