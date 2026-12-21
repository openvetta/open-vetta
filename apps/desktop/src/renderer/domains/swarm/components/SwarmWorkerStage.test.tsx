// @vitest-environment jsdom
import { swarmMember, swarmView, modelPost } from "@domains/swarm/swarm-fixtures.test-support";
import { activeSessionAtom } from "@shared/store/atoms";
import { EMPTY_SWARM_SESSION, swarmSessionAtom } from "@shared/store/swarm-atoms";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import type { CodingAgentSwarmView } from "@vetta/coding-agent/session-extensions";
import { getDefaultStore } from "jotai";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { swarmWorkerStageAtom } from "../swarm-worker-target";
import { SwarmWorkerStage } from "./SwarmWorkerStage";

const navigate = vi.fn();
vi.mock("@tanstack/react-router", () => ({ useNavigate: () => navigate }));
vi.mock("react-i18next", () => ({
	useTranslation: () => ({
		t: (key: string, options?: Record<string, unknown>) => (options ? `${key} ${JSON.stringify(options)}` : key),
		i18n: { language: "en" },
	}),
}));
// The record is the session viewer's own component and hook; here they only need to show which file is read.
vi.mock("@domains/conversation/hooks/useSessionHistoryViewer", () => ({
	useSessionHistoryViewer: (path: string | undefined) => ({
		messages: path ? [{ id: `message of ${path}` }] : [],
		error: undefined,
	}),
}));
// The user's models as the model picker lists them.
vi.mock("@shared/components/ModelSelect/useModelOptions", () => ({
	useModelOptions: () => ({ options: [{ provider: "anthropic", modelId: "fast", displayName: "Fast Model", key: "anthropic/fast" }] }),
}));
vi.mock("@domains/conversation/components/TranscriptConversation", () => ({
	TranscriptConversation: ({ messages }: { messages: readonly { id: string }[] }) => (
		<div data-testid="record">{messages.map((message) => message.id).join(",")}</div>
	),
}));

const store = getDefaultStore();

const VIEW = swarmView({
	members: [
		swarmMember("api", {
			colorIndex: 0,
			state: { kind: "working", retry: null },
			todoProgress: { done: 2, total: 5 },
			unlandedFileCount: 3,
			costTotal: 0.42,
			sessionFile: "/s/.subagents/api.jsonl",
			model: "anthropic/fast",
		}),
		swarmMember("ui", {
			colorIndex: 1,
			state: { kind: "retired" },
			sessionFile: "/s/.subagents/ui.jsonl",
			model: "relay/gone",
		}),
	],
});

function showSwarm(view: CodingAgentSwarmView | null, posts = EMPTY_SWARM_SESSION.posts) {
	act(() => store.set(swarmSessionAtom("runtime-1"), { view, posts, callouts: [] }));
}

const open = (worker: string) => act(() => store.set(swarmWorkerStageAtom, { sessionId: "runtime-1", worker }));

describe("the worker stage", () => {
	beforeEach(() => {
		vi.clearAllMocks();
		vi.spyOn(document, "hasFocus").mockReturnValue(true);
		store.set(activeSessionAtom, { runtimeId: "runtime-1", cwd: "/project", sessionPath: "/s/main.jsonl" } as never);
		store.set(swarmWorkerStageAtom, null);
		showSwarm(VIEW, [modelPost(1, "coordinator", ["api", "ui"], "question", "Move the avatar field to the new API.")]);
	});
	afterEach(() => {
		cleanup();
		vi.restoreAllMocks();
	});

	it("shows the worker's record and what it is working on", () => {
		render(<SwarmWorkerStage />);
		expect(screen.queryByTestId("record")).toBeNull();
		open("api");
		expect(screen.getByTestId("record").textContent).toBe("message of /s/.subagents/api.jsonl");
		expect(document.querySelector("[data-worker-status]")?.textContent).toBe("state.working");
		expect(document.querySelector("[data-worker-brief]")?.textContent).toBe("Move the avatar field to the new API.");
		expect(screen.getByRole("progressbar").getAttribute("aria-label")).toBe('todo {"done":2,"total":5}');
		expect(document.querySelector("[data-worker-unlanded]")?.textContent).toBe('unlanded {"count":3}');
		expect(screen.getByText("$0.42")).toBeTruthy();
		expect(screen.getByText("workerStage.copy.git-worktree")).toBeTruthy();
		expect(document.querySelector("[data-worker-model]")?.textContent).toBe("Fast Model");
	});

	it("names a model the user no longer has by the key the record keeps", () => {
		render(<SwarmWorkerStage />);
		open("ui");
		expect(document.querySelector("[data-worker-model]")?.textContent).toBe("relay/gone");
	});

	it("follows the worker's state while the stage is open", () => {
		render(<SwarmWorkerStage />);
		open("api");
		showSwarm({ ...VIEW, members: VIEW.members.map((member) => ({ ...member, state: { kind: "idle" } })) });
		expect(document.querySelector("[data-worker-status]")?.textContent).toBe("state.idle");
	});

	it("opens a retired worker's record, and a worker of an ended swarm, all the same", () => {
		render(<SwarmWorkerStage />);
		open("ui");
		expect(document.querySelector("[data-worker-status]")?.textContent).toBe("state.retired");
		expect(screen.getByTestId("record").textContent).toBe("message of /s/.subagents/ui.jsonl");

		showSwarm({
			...VIEW,
			phase: { kind: "ended", at: 9 },
			members: VIEW.members.map((member) => ({ ...member, state: { kind: "retired" } })),
		});
		expect(document.querySelector("[data-worker-status]")?.textContent).toBe("state.retired");
		expect(screen.getByTestId("record").textContent).toBe("message of /s/.subagents/ui.jsonl");
	});

	it("leaves for the session page only from the secondary entry, closing the stage on the way", () => {
		render(<SwarmWorkerStage />);
		open("api");
		expect(navigate.mock.calls).toEqual([]);
		fireEvent.click(screen.getByRole("button", { name: "workerStage.openSession" }));
		expect(navigate.mock.calls).toEqual([
			[
				{
					to: "/viewer/$path",
					params: { path: encodeURIComponent("/s/.subagents/api.jsonl") },
					search: { origin: "subagent" },
				},
			],
		]);
		expect(screen.queryByTestId("record")).toBeNull();
	});

	it("offers no session page for a worker that has no record file yet", () => {
		showSwarm({ ...VIEW, members: [swarmMember("api", { sessionFile: null })] });
		render(<SwarmWorkerStage />);
		open("api");
		expect(screen.queryByRole("button", { name: "workerStage.openSession" })).toBeNull();
	});
});
