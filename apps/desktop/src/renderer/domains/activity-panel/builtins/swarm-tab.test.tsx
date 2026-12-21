// @vitest-environment jsdom
import { modelPost, swarmMember, swarmView } from "@domains/swarm/swarm-fixtures.test-support";
import { swarmEndRequestAtom } from "@domains/swarm/swarm-actions";
import { swarmPanelModeAtom } from "@domains/swarm/swarm-hooks";
import { activityPanelOpenAtom } from "@shared/store/atoms";
import { EMPTY_SWARM_SESSION, swarmSessionAtom } from "@shared/store/swarm-atoms";
import { act, cleanup, fireEvent, render, renderHook, screen, waitFor } from "@testing-library/react";
import type { CodingAgentSwarmView } from "@vetta/coding-agent/session-extensions";
import { getDefaultStore } from "jotai";
import { type ReactNode, Suspense } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ActivityTabActivationContextProvider } from "../registry/activation-context";
import { ActivityPanelContextProvider } from "../registry/context";

const navigate = vi.fn();
vi.mock("@tanstack/react-router", () => ({ useNavigate: () => navigate }));
vi.mock("react-i18next", () => ({
	useTranslation: () => ({
		t: (key: string, options?: Record<string, unknown>) => (options ? `${key} ${JSON.stringify(options)}` : key),
		i18n: { language: "en" },
	}),
}));

const { swarmTabDefinition } = await import("./swarm-tab.js");
const store = getDefaultStore();
const swarm = {
	readBoardPage: vi.fn(async () => ({ posts: [], hasMore: false })),
	directMessage: vi.fn(),
	end: vi.fn(),
	resumeAfterRestart: vi.fn(),
	undoLanding: vi.fn(async () => ({ ok: true as const })),
	restoreDiscard: vi.fn(async () => ({ ok: true as const })),
};

function wrapper({ children }: { children: ReactNode }) {
	return (
		<ActivityPanelContextProvider
			value={{ workspace: { id: "workspace", cwd: "/project", runtimeIds: ["runtime-1"] }, knowledgeHistory: false }}
		>
			<ActivityTabActivationContextProvider value={true}>
				<Suspense fallback={null}>{children}</Suspense>
			</ActivityTabActivationContextProvider>
		</ActivityPanelContextProvider>
	);
}

function showSwarm(view: CodingAgentSwarmView | null, posts = EMPTY_SWARM_SESSION.posts) {
	act(() => store.set(swarmSessionAtom("runtime-1"), { view, posts, callouts: [] }));
}

const RUNNING = swarmView({
	lastPostSeq: 1,
	costTotal: 0.42,
	members: [
		swarmMember("api", { state: { kind: "working", retry: null }, sessionFile: "/s/.subagents/api.jsonl" }),
		swarmMember("ui", { colorIndex: 1, state: { kind: "idle" } }),
	],
	landings: [
		{ kind: "landed", id: "l1", rev: 1, member: "api", files: ["a.ts"], verified: false, at: 2, status: "applied" },
		{ kind: "discarded", id: "l2", rev: 1, member: "ui", snapshotRef: "snap", at: 3, status: "discarded" },
	] as unknown as CodingAgentSwarmView["landings"],
});

async function renderPanel() {
	const Tab = swarmTabDefinition.component;
	const result = render(<Tab />, { wrapper });
	await screen.findByRole("list");
	return result;
}

describe("activity panel swarm tab", () => {
	beforeEach(() => {
		vi.clearAllMocks();
		vi.stubGlobal(
			"ResizeObserver",
			class {
				observe() {}
				unobserve() {}
				disconnect() {}
			},
		);
		// jsdom has no layout or focus: give the post feed a viewport and the window focus.
		vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(480);
		vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(400);
		vi.spyOn(document, "hasFocus").mockReturnValue(true);
		localStorage.clear();
		store.set(swarmPanelModeAtom, "board");
		Object.assign(window, { vetta: { session: { swarm } } });
		store.set(activityPanelOpenAtom, true);
		store.set(swarmEndRequestAtom, null);
		showSwarm(null);
	});
	afterEach(() => {
		cleanup();
		vi.unstubAllGlobals();
		vi.restoreAllMocks();
	});

	it("appears while the session runs a swarm, badges its busy workers, and leaves when it ends", () => {
		const meta = renderHook(() => swarmTabDefinition.useMeta(), { wrapper });
		expect(meta.result.current).toBeNull();

		showSwarm(RUNNING);
		expect(meta.result.current).toMatchObject({ label: "tab", badge: 1 });

		showSwarm(null);
		expect(meta.result.current).toBeNull();
	});

	it("opens on the board, remembers the hive once picked, and shows the summary line", async () => {
		showSwarm(RUNNING, [modelPost(1, "coordinator", ["api"], "question", "start on the API")]);
		const first = await renderPanel();
		expect(screen.getByText("start on the API")).toBeTruthy();
		expect(document.querySelector("[data-swarm-summary]")?.textContent).toContain("$0.42");

		fireEvent.click(screen.getByRole("button", { name: "view.hive" }));
		expect(screen.queryByText("start on the API")).toBeNull();
		first.unmount();

		render(<swarmTabDefinition.component />, { wrapper });
		// The hive draws every member in a cell; the board's post feed is gone.
		await waitFor(() => expect(screen.getByRole("button", { name: "view.hive" })).toBeTruthy());
		expect(screen.queryByText("start on the API")).toBeNull();
		expect(localStorage.getItem("vetta-swarm-panel-mode")).toBe('"hive"');
	});

	it("opens a worker's record in the read-only viewer", async () => {
		showSwarm(RUNNING);
		await renderPanel();
		fireEvent.click(document.querySelector('[data-worker="api"]') as HTMLElement);
		expect(navigate.mock.calls).toEqual([
			[
				{
					to: "/viewer/$path",
					params: { path: encodeURIComponent("/s/.subagents/api.jsonl") },
					search: { origin: "subagent" },
				},
			],
		]);
	});

	it("asks the end stage what to do when ending finds unlanded changes", async () => {
		swarm.end.mockResolvedValueOnce({ ok: false, error: "needs-user-choice", workers: ["api"] });
		showSwarm(RUNNING);
		await renderPanel();
		fireEvent.click(screen.getByRole("button", { name: "endSwarm" }));
		await waitFor(() => expect(store.get(swarmEndRequestAtom)).toEqual({ sessionId: "runtime-1" }));
		expect(swarm.end.mock.calls).toEqual([["runtime-1"]]);
	});

	it("undoes a landing and restores a discard from the landing log", async () => {
		showSwarm(RUNNING);
		await renderPanel();
		fireEvent.click(screen.getByRole("button", { name: /landingLog.title/ }));
		expect(screen.getByText("landingLog.unverified")).toBeTruthy();
		fireEvent.click(screen.getByRole("button", { name: "landingLog.undo" }));
		await waitFor(() => expect(swarm.undoLanding.mock.calls).toEqual([["runtime-1", "l1"]]));
		fireEvent.click(screen.getByRole("button", { name: "landingLog.restore" }));
		await waitFor(() => expect(swarm.restoreDiscard.mock.calls).toEqual([["runtime-1", "l2"]]));
	});

	it("freezes the bees while the activity panel is closed", async () => {
		showSwarm(RUNNING);
		await renderPanel();
		const scope = () => document.querySelector("[data-swarm-panel] > div");
		expect(scope()?.classList.contains("swarm-motion-paused")).toBe(false);
		act(() => store.set(activityPanelOpenAtom, false));
		expect(scope()?.classList.contains("swarm-motion-paused")).toBe(true);
	});
});
