// @vitest-environment jsdom
import { activeSessionAtom, activityPanelOpenAtom, activityPanelTabByProjectAtom } from "@shared/store/atoms";
import { EMPTY_SWARM_SESSION, swarmSessionAtom } from "@shared/store/swarm-atoms";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { CodingAgentSwarmView } from "@vetta/coding-agent/session-extensions";
import { getDefaultStore } from "jotai";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { swarmEndRequestAtom } from "../swarm-actions";
import { swarmMember, swarmView } from "../swarm-fixtures.test-support";
import { SwarmStages } from "./SwarmStages";

vi.mock("react-i18next", () => ({
	useTranslation: () => ({
		t: (key: string, options?: Record<string, unknown>) => (options ? `${key} ${JSON.stringify(options)}` : key),
		i18n: { language: "en" },
	}),
}));

const store = getDefaultStore();
const swarm = {
	readBoardPage: vi.fn(),
	directMessage: vi.fn(),
	end: vi.fn(async () => ({ ok: true as const })),
	resumeAfterRestart: vi.fn(async () => ({ ok: true as const })),
	undoLanding: vi.fn(),
	restoreDiscard: vi.fn(),
};

function showSwarm(view: CodingAgentSwarmView | null) {
	act(() => store.set(swarmSessionAtom("runtime-1"), { ...EMPTY_SWARM_SESSION, view }));
}

const MEMBERS = [
	swarmMember("api", {
		unlandedChanges: true,
		unlandedFileCount: 3,
		state: { kind: "paused", unfinishedTurn: true },
		title: "Fix the API",
	}),
	swarmMember("ui", { colorIndex: 1, state: { kind: "paused", unfinishedTurn: false } }),
];

describe("swarm stages", () => {
	beforeEach(() => {
		vi.clearAllMocks();
		Object.assign(window, {
			vetta: { session: { swarm } },
		});
		store.set(activeSessionAtom, { runtimeId: "runtime-1", cwd: "/project", sessionPath: "/s/main.jsonl" } as never);
		store.set(swarmEndRequestAtom, null);
		store.set(activityPanelOpenAtom, false);
		store.set(activityPanelTabByProjectAtom, new Map());
		showSwarm(null);
	});
	afterEach(cleanup);

	it("asks what to do with unlanded changes when the swarm is ending, and lands them all", async () => {
		render(<SwarmStages />);
		showSwarm(swarmView({ phase: { kind: "ending", at: 5 }, members: MEMBERS }));
		expect(screen.getByText('stage.end.title {"count":1}')).toBeTruthy();
		expect(screen.getAllByText('stage.end.changes {"count":3}').length).toBeGreaterThan(0);
		fireEvent.click(screen.getByRole("button", { name: "stage.end.landAll" }));
		await waitFor(() => expect(swarm.end.mock.calls).toContainEqual(["runtime-1", { kind: "land-all" }]));
	});

	it("discards everything after a snapshot when the user chooses to", async () => {
		render(<SwarmStages />);
		showSwarm(swarmView({ phase: { kind: "ending", at: 5 }, members: MEMBERS }));
		fireEvent.click(screen.getByRole("button", { name: "stage.end.discardAll" }));
		await waitFor(() => expect(swarm.end.mock.calls).toContainEqual(["runtime-1", { kind: "discard-all" }]));
	});

	it("opens on the user's own end request, and keeps running when they back out", () => {
		render(<SwarmStages />);
		showSwarm(swarmView({ members: MEMBERS }));
		expect(screen.queryByText("stage.end.landAll")).toBeNull();
		act(() => store.set(swarmEndRequestAtom, { sessionId: "runtime-1" }));
		expect(screen.getByRole("button", { name: "stage.end.landAll" })).toBeTruthy();
		fireEvent.click(screen.getByRole("button", { name: "stage.end.keepRunning" }));
		expect(screen.queryByRole("button", { name: "stage.end.landAll" })).toBeNull();
		expect(store.get(swarmEndRequestAtom)).toBeNull();
		expect(swarm.end.mock.calls).toEqual([]);
	});

	it("sends the user to the swarm tab to look at each worker", () => {
		render(<SwarmStages />);
		showSwarm(swarmView({ phase: { kind: "ending", at: 5 }, members: MEMBERS }));
		fireEvent.click(screen.getByRole("button", { name: "stage.end.reviewEach" }));
		expect(store.get(activityPanelOpenAtom)).toBe(true);
		expect(store.get(activityPanelTabByProjectAtom).get("/project")).toBe("swarm");
		expect(screen.queryByRole("button", { name: "stage.end.landAll" })).toBeNull();
	});

	it("offers to continue or end after a restart, listing the workers cut short", async () => {
		render(<SwarmStages />);
		showSwarm(swarmView({ phase: { kind: "paused", reason: "app-restart", at: 7 }, members: MEMBERS }));
		expect(screen.getByText('stage.restart.unfinished {"count":1}')).toBeTruthy();
		expect(screen.getByText("Fix the API")).toBeTruthy();
		fireEvent.click(screen.getByRole("button", { name: "stage.restart.continue" }));
		await waitFor(() => expect(swarm.resumeAfterRestart.mock.calls).toContainEqual(["runtime-1", "continue"]));
		fireEvent.click(screen.getByRole("button", { name: "stage.restart.end" }));
		await waitFor(() => expect(swarm.resumeAfterRestart.mock.calls).toEqual([["runtime-1", "continue"], ["runtime-1", "end"]]));
	});

	it("leaves the swarm paused when the user picks later, until it pauses again", () => {
		render(<SwarmStages />);
		showSwarm(swarmView({ phase: { kind: "paused", reason: "app-restart", at: 7 }, members: MEMBERS }));
		fireEvent.click(screen.getByRole("button", { name: "stage.restart.later" }));
		expect(screen.queryByRole("button", { name: "stage.restart.continue" })).toBeNull();
		showSwarm(swarmView({ phase: { kind: "paused", reason: "app-restart", at: 9 }, members: MEMBERS }));
		expect(screen.getByRole("button", { name: "stage.restart.continue" })).toBeTruthy();
	});

	it("shows the spend against the limit the swarm reports and can end the swarm from there", async () => {
		render(<SwarmStages />);
		showSwarm(
			swarmView({
				phase: { kind: "paused", reason: "cost-limit", at: 8 },
				costTotal: 5.4,
				costPauseLimit: 5,
				members: MEMBERS,
			}),
		);
		await waitFor(() => expect(screen.getAllByText("$5.00").length).toBeGreaterThan(0));
		expect(screen.getAllByText("$5.40").length).toBeGreaterThan(0);
		fireEvent.click(screen.getByRole("button", { name: "stage.spend.end" }));
		await waitFor(() => expect(swarm.end.mock.calls).toContainEqual(["runtime-1"]));
	});
});
