// @vitest-environment jsdom
import { modelPost, swarmMember, swarmView } from "@domains/swarm/swarm-fixtures.test-support";
import { swarmEndRequestAtom } from "@domains/swarm/swarm-actions";
import { pickedSwarmAtom, swarmPanelModeAtom } from "@domains/swarm/swarm-hooks";
import { activityPanelOpenAtom, filePreviewAtom, filePreviewContextReadonlyAtom } from "@shared/store/atoms";
import { EMPTY_SWARM_SESSION, swarmSessionAtom } from "@shared/store/swarm-atoms";
import { act, cleanup, fireEvent, render, renderHook, screen, waitFor } from "@testing-library/react";
import type { CodingAgentEarlierSwarmRecord, CodingAgentSwarmView } from "@vetta/coding-agent/session-extensions";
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
// The tab loads its panel lazily; loading it here keeps the first render inside findBy's timeout.
await import("@domains/swarm/components/SwarmTabPanel");

/** Opens the swarm switcher and picks one of the session's swarms. */
async function pickSwarm(option: string): Promise<void> {
	fireEvent.keyDown(screen.getByRole("button", { name: "switcher.label" }), { key: "Enter" });
	fireEvent.click(await screen.findByRole("menuitemradio", { name: new RegExp(`^${option}`) }));
}
const sessionOf = (path: string, title: string) => ({
	to: "/viewer/$path",
	params: { path: encodeURIComponent(path) },
	search: { origin: "subagent", title },
});
const store = getDefaultStore();
const swarm = {
	readBoardPage: vi.fn(async () => ({ posts: [], hasMore: false })),
	readEarlier: vi.fn(async () => null as CodingAgentEarlierSwarmRecord | null),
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
		{ kind: "landed", id: "l1", rev: 1, member: "api", files: ["a.ts"], verified: false, verdictOutdated: false, at: 2, status: "applied" },
		{ kind: "discarded", id: "l2", rev: 1, member: "ui", snapshotRef: "snap", at: 3, status: "discarded" },
	] as unknown as CodingAgentSwarmView["landings"],
});

/** The same swarm after the user ended it: everyone retired, the landings left as they were. */
const ENDED: CodingAgentSwarmView = {
	...RUNNING,
	phase: { kind: "ended", at: 9 },
	members: RUNNING.members.map((member) => ({ ...member, state: { kind: "retired" }, unlandedFileCount: 0 })),
};

async function renderPanel() {
	const Tab = swarmTabDefinition.component;
	const result = render(<Tab />, { wrapper });
	await waitFor(() => expect(document.querySelector("[data-swarm-panel]")).not.toBeNull());
	return result;
}

describe("activity panel swarm tab", () => {
	beforeEach(() => {
		store.set(pickedSwarmAtom, null);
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
		store.set(swarmPanelModeAtom, "overview");
		Object.assign(window, { vetta: { session: { swarm } } });
		store.set(activityPanelOpenAtom, true);
		store.set(swarmEndRequestAtom, null);
		store.set(filePreviewAtom, null);
		showSwarm(null);
	});
	afterEach(() => {
		cleanup();
		vi.unstubAllGlobals();
		vi.restoreAllMocks();
	});

	it("appears while the session runs a swarm, badges its busy workers, and stays without a badge afterwards", () => {
		const meta = renderHook(() => swarmTabDefinition.useMeta(), { wrapper });
		expect(meta.result.current).toBeNull();

		showSwarm(RUNNING);
		expect(meta.result.current).toMatchObject({ label: "tab", badge: 1 });

		showSwarm(ENDED);
		expect(meta.result.current).toMatchObject({ label: "tab" });
		expect(meta.result.current?.badge).toBeUndefined();

		showSwarm(null);
		expect(meta.result.current).toBeNull();
	});

	it("opens on the goal and tasks, and shows one worker's brief when it is picked", async () => {
		showSwarm(
			{
				...RUNNING,
				goal: "Ship avatars",
				tasks: [{ id: 1, title: "Build the API", worker: "api" as CodingAgentSwarmView["tasks"][number]["worker"], status: "in_progress" }],
			},
			[modelPost(1, "coordinator", ["api"], "question", "start on the API")],
		);
		await renderPanel();
		expect(screen.getByText("Ship avatars")).toBeTruthy();
		expect(screen.getByText("Build the API")).toBeTruthy();
		expect(screen.queryByText("start on the API")).toBeNull();
		fireEvent.click(document.querySelector('[data-member="api"]') as HTMLElement);
		expect(screen.getByText("start on the API")).toBeTruthy();
		expect(screen.queryByText("Ship avatars")).toBeNull();
	});

	it("switches to the board, remembers the hive once picked, and shows the summary line", async () => {
		showSwarm(RUNNING, [modelPost(1, "coordinator", ["api"], "question", "start on the API")]);
		const first = await renderPanel();
		fireEvent.click(screen.getByRole("button", { name: "view.board" }));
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

	it("opens a worker's own session", async () => {
		showSwarm(RUNNING);
		await renderPanel();
		fireEvent.click(document.querySelector('[data-member="api"]') as HTMLElement);
		fireEvent.click(screen.getByRole("button", { name: "overview.openRecord" }));
		expect(navigate.mock.calls).toEqual([[sessionOf("/s/.subagents/api.jsonl", "@api")]]);
	});

	it("opens the session of an earlier swarm's worker", async () => {
		const earlier = swarmView({
			swarmId: "swarm-0",
			phase: { kind: "ended", at: 5 },
			members: [swarmMember("old-bee", { state: { kind: "retired" } })],
		});
		swarm.readEarlier.mockResolvedValueOnce({ view: earlier, posts: [] });
		showSwarm({ ...ENDED, earlierSwarms: [{ swarmId: "swarm-0", startedAt: 1, endedAt: 5, goal: null, tasks: [], workerCount: 1 }] });
		await renderPanel();
		await pickSwarm("switcher.earlier");
		await waitFor(() => expect(document.querySelector('[data-member="old-bee"]')).not.toBeNull());
		fireEvent.click(document.querySelector('[data-member="old-bee"]') as HTMLElement);
		fireEvent.click(screen.getByRole("button", { name: "overview.openRecord" }));
		expect(navigate.mock.calls).toEqual([[sessionOf("/sessions/.subagents/old-bee.jsonl", "@old-bee")]]);
	});

	it("pauses from the panel while the coordinator rests, then continues", async () => {
		const aborted: string[] = [];
		// Stopping the session is what pauses its swarm (main process, `stopSessionBackgroundWork`).
		const abort = async (id: string) => {
			aborted.push(id);
			showSwarm({ ...RUNNING, phase: { kind: "paused", reason: "user-stop", at: 5 } });
		};
		swarm.resumeAfterRestart.mockImplementation(async () => {
			showSwarm(RUNNING);
			return { ok: true };
		});
		Object.assign(window, { vetta: { session: { swarm, abort } } });
		showSwarm(RUNNING);
		await renderPanel();

		fireEvent.click(screen.getByRole("button", { name: "pauseSwarm" }));
		fireEvent.click(await screen.findByRole("button", { name: "resumeSwarm" }));
		expect(await screen.findByRole("button", { name: "pauseSwarm" })).toBeTruthy();
		expect(aborted).toEqual(["runtime-1"]);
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
		fireEvent.click(screen.getByRole("button", { name: "view.landings" }));
		// Nobody verified it: the log names the files and raises no warning.
		expect(screen.getByText("a.ts")).toBeTruthy();
		expect(document.querySelector("[data-verdict]")).toBeNull();
		fireEvent.click(screen.getByRole("button", { name: "landingLog.undo" }));
		await waitFor(() => expect(swarm.undoLanding.mock.calls).toEqual([["runtime-1", "l1"]]));
		fireEvent.click(screen.getByRole("button", { name: "landingLog.restore" }));
		await waitFor(() => expect(swarm.restoreDiscard.mock.calls).toEqual([["runtime-1", "l2"]]));
	});

	it("opens a landed file from the coordinator's directory, with the landing's other files beside it", async () => {
		showSwarm({
			...RUNNING,
			landings: [{ ...RUNNING.landings[0], files: ["src/a.ts", "b.ts"] }] as CodingAgentSwarmView["landings"],
		});
		await renderPanel();
		fireEvent.click(screen.getByRole("button", { name: "view.landings" }));
		fireEvent.click(screen.getByRole("button", { name: "b.ts" }));
		expect(store.get(filePreviewContextReadonlyAtom)).toEqual({
			items: [
				{ name: "a.ts", path: "/project/src/a.ts" },
				{ name: "b.ts", path: "/project/b.ts" },
			],
			index: 1,
		});
	});

	it("names a verdict only when a verifier gave one, and offers no landings view before anything landed", async () => {
		const landed = RUNNING.landings[0]!;
		showSwarm({
			...RUNNING,
			landings: [
				{ ...landed, id: "ok", verified: true },
				{ ...landed, id: "late", verdictOutdated: true },
			] as CodingAgentSwarmView["landings"],
		});
		const first = await renderPanel();
		fireEvent.click(screen.getByRole("button", { name: "view.landings" }));
		const verdict = (id: string) =>
			document.querySelector(`[data-landing="${id}"] [data-verdict]`)?.getAttribute("data-verdict");
		expect([verdict("ok"), verdict("late")]).toEqual(["verified", "outdated"]);
		first.unmount();
		showSwarm({ ...RUNNING, landings: [] });
		await renderPanel();
		expect(screen.queryByRole("button", { name: "view.landings" })).toBeNull();
	});

	it("reviews an ended swarm read-only: overview, board and landing log stay, the actions go", async () => {
		showSwarm(ENDED, [modelPost(1, "coordinator", ["api"], "question", "start on the API")]);
		await renderPanel();
		fireEvent.click(screen.getByRole("button", { name: "view.board" }));
		expect(screen.getByText("start on the API")).toBeTruthy();
		fireEvent.click(screen.getByRole("button", { name: "view.overview" }));
		expect(document.querySelector("[data-swarm-footer]")).toBeNull();
		expect(screen.queryByRole("button", { name: "endSwarm" })).toBeNull();
		expect(screen.queryByRole("button", { name: "pauseSwarm" })).toBeNull();
		// Every worker is listed, retired, without opening the group first.
		expect(document.querySelector('[data-member="api"]')?.getAttribute("data-state")).toBe("retired");
		expect(document.querySelector('[data-member="ui"]')?.getAttribute("data-state")).toBe("retired");
		// The landing log has no undo or restore.
		fireEvent.click(screen.getByRole("button", { name: "view.landings" }));
		expect(screen.getByText("a.ts")).toBeTruthy();
		expect(screen.queryByRole("button", { name: "landingLog.undo" })).toBeNull();
		expect(screen.queryByRole("button", { name: "landingLog.restore" })).toBeNull();
	});

	it("switches to an earlier swarm of the session and back to the latest", async () => {
		const earlier = swarmView({
			swarmId: "swarm-0",
			phase: { kind: "ended", at: 5 },
			costTotal: 0.1,
			members: [swarmMember("old-bee", { state: { kind: "retired" } })],
		});
		swarm.readEarlier.mockResolvedValueOnce({ view: earlier, posts: [] });
		showSwarm({ ...ENDED, earlierSwarms: [{ swarmId: "swarm-0", startedAt: 1, endedAt: 5, goal: null, tasks: [], workerCount: 1 }] });
		await renderPanel();
		expect(document.querySelector('[data-member="old-bee"]')).toBeNull();

		await pickSwarm("switcher.earlier");
		await waitFor(() => expect(document.querySelector('[data-member="old-bee"]')).not.toBeNull());
		expect(document.querySelector('[data-member="api"]')).toBeNull();

		await pickSwarm("switcher.latest");
		await waitFor(() => expect(document.querySelector('[data-member="api"]')).not.toBeNull());
	});

	it("offers no switcher while the session has run only one swarm", async () => {
		showSwarm(ENDED);
		await renderPanel();
		expect(screen.queryByRole("button", { name: "switcher.label" })).toBeNull();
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
