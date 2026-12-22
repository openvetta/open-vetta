import { EMPTY_SWARM_SESSION, type SwarmSessionState } from "@shared/store/swarm-atoms";
import type { VisibleState } from "@vetta/runtime-swarm";
import { describe, expect, it } from "vitest";
import { autoReply, directivePost, modelPost, swarmMember, swarmView, systemPost } from "./swarm-fixtures.test-support";
import {
	type SwarmMappingContext,
	swarmPostView,
	swarmUnfinishedWorkers,
	swarmUnlandedWorkers,
	swarmWorkerStatus,
	toSwarmViewModel,
} from "./swarm-view-model-mapping";

const NOW = 10 * 60_000;
const context: SwarmMappingContext = { now: NOW, browserProfile: (id) => `browser profile ${id}` };

describe("swarm worker status", () => {
	it.each<[string, VisibleState, unknown]>([
		["working", { kind: "working", retry: null }, { kind: "working" }],
		[
			"working with a retry",
			{ kind: "working", retry: { used: 1, max: 2 } },
			{ kind: "working", retry: { attempt: 1, max: 2 } },
		],
		[
			"waiting on a command",
			{
				kind: "waiting",
				wait: { kind: "background-command", label: "claude -p", since: NOW - 12 * 60_000 - 5, reminded: false },
			},
			{ kind: "waiting", waitingFor: { what: "claude -p", minutes: 12 } },
		],
		[
			"waiting on a browser profile",
			{ kind: "waiting", wait: { kind: "browser-profile", profileId: "work", since: NOW } },
			{ kind: "waiting", waitingFor: { what: "browser profile work", minutes: 0 } },
		],
		["idle", { kind: "idle" }, { kind: "idle" }],
		["queued", { kind: "queued" }, { kind: "queued" }],
		[
			"blocked by a sync conflict",
			{ kind: "blocked", reason: { kind: "sync-conflict", files: ["a.ts", "b.ts"] } },
			{ kind: "blocked", cause: { kind: "sync-conflict", files: 2 } },
		],
		[
			"blocked after its retries ran out",
			{ kind: "blocked", reason: { kind: "retry-exhausted", message: "529" } },
			{ kind: "blocked", cause: { kind: "request-failed" } },
		],
		["retired", { kind: "retired" }, { kind: "retired" }],
		["paused (the swarm-wide pause draws it)", { kind: "paused", unfinishedTurn: true }, { kind: "idle" }],
	])("maps %s", (_label, state, expected) => {
		expect(swarmWorkerStatus(state, context)).toEqual(expected);
	});
});

describe("swarm posts", () => {
	it("keeps a member's message with its intent and recipients as written", () => {
		expect(swarmPostView(modelPost(4, "api", ["ui", "all"], "question", "which schema?"))).toEqual({
			kind: "message",
			seq: 4,
			from: "api",
			to: ["ui", "all"],
			intent: "question",
			text: "which schema?",
		});
	});

	it("shows a turn's final reply as a reply to whoever asked", () => {
		expect(swarmPostView(autoReply(5, "api", ["coordinator"], "done"))).toMatchObject({
			kind: "message",
			from: "api",
			to: ["coordinator"],
			intent: "reply",
			text: "done",
		});
	});

	it("shows the user's direct message to a worker as a fact, not as a post by the user", () => {
		expect(swarmPostView(directivePost(6, "api", "also check the migration"))).toEqual({
			kind: "system",
			seq: 6,
			event: { kind: "directive", worker: "api", excerpt: "also check the migration" },
		});
	});

	it.each([
		[
			{
				kind: "landed",
				member: "api",
				landingId: "l1",
				files: ["a", "b", "c"],
				verified: false,
				verdictOutdated: true,
			},
			{ kind: "landed", worker: "api", files: 3, verdict: "outdated" },
		],
		[
			{ kind: "discarded", member: "api", landingId: "l2" },
			{ kind: "discarded", worker: "api" },
		],
		[
			{ kind: "retired", member: "api" },
			{ kind: "retired", worker: "api" },
		],
		[
			{ kind: "sync-conflict", member: "api", files: ["a"] },
			{ kind: "conflict", worker: "api", files: 1 },
		],
	])("shows the kernel's %o as a system post", (notice, event) => {
		expect(swarmPostView(systemPost(7, notice))).toEqual({ kind: "system", seq: 7, event });
	});

	it("leaves out the reminders the kernel writes only for the coordinator", () => {
		expect(swarmPostView(systemPost(8, { kind: "all-idle" }))).toBeNull();
		expect(swarmPostView(systemPost(9, { kind: "long-command", member: "api", label: "x", since: 0 }))).toBeNull();
	});
});

describe("swarm view model", () => {
	const state = (overrides: Partial<SwarmSessionState>): SwarmSessionState => ({
		...EMPTY_SWARM_SESSION,
		...overrides,
	});

	it("is null while the session has no swarm", () => {
		expect(toSwarmViewModel(EMPTY_SWARM_SESSION, context)).toBeNull();
	});

	it("maps members by their spawn order, cost and unlanded files", () => {
		const view = swarmView({
			coordinator: { kind: "working", integrating: [] },
			costTotal: 1.27,
			mayExcludeExternalCost: true,
			goal: "Ship avatars",
			members: [
				swarmMember("api", {
					title: "Own the API",
					todos: [{ content: "Read", status: "done" }],
					colorIndex: 0,
					costTotal: 0.5,
					unlandedChanges: true,
					unlandedFileCount: 4,
					todoProgress: { done: 1, total: 3 },
				}),
				swarmMember("old", {
					colorIndex: 1,
					state: { kind: "retired" },
				}),
				// Restored from a discard: retired, but its copy waits for the coordinator to land it.
				swarmMember("back", {
					colorIndex: 3,
					state: { kind: "retired" },
					unlandedChanges: true,
					unlandedFileCount: 2,
				}),
				swarmMember("check", { kind: "verifier", colorIndex: 2, workingCopy: null }),
			],
		});
		const model = toSwarmViewModel(
			state({ view, posts: [modelPost(1, "coordinator", ["api"], "question", "Build it.")] }),
			context,
		);
		expect(model?.goal).toBe("Ship avatars");
		expect(model?.coordinator.state).toBe("thinking");
		expect(model?.totalCostUsd).toBe(1.27);
		expect(model?.paused).toBe(false);
		expect(model?.excludesExternalCost).toBe(true);
		expect(model?.workers).toEqual([
			{
				id: "api",
				name: "api",
				kind: "general",
				dispatchIndex: 0,
				status: { kind: "idle" },
				todo: { done: 1, total: 3 },
				todos: [{ content: "Read", status: "done" }],
				title: "Own the API",
				brief: "Build it.",
				costUsd: 0.5,
				unlandedFiles: 4,
				hasSession: true,
			},
			expect.objectContaining({ id: "old", status: { kind: "retired" }, unlandedFiles: 0 }),
			expect.objectContaining({ id: "back", status: { kind: "retired" }, unlandedFiles: 2 }),
			expect.objectContaining({ id: "check", kind: "verifier", dispatchIndex: 2, unlandedFiles: 0 }),
		]);
	});

	it("draws call-outs while running and hides them while paused", () => {
		const callouts = [{ seq: 1, from: "coordinator", to: "api", intent: "question" as const, armed: true }];
		const running = toSwarmViewModel(state({ view: swarmView(), callouts }), context);
		expect(running?.callouts).toEqual([{ from: "coordinator", to: "api", intent: "question" }]);
		const paused = toSwarmViewModel(
			state({ view: swarmView({ phase: { kind: "paused", reason: "user-stop", at: 1 } }), callouts }),
			context,
		);
		expect(paused?.paused).toBe(true);
		expect(paused?.callouts).toEqual([]);
	});

	it("puts the board in seq order and drops what the board does not show", () => {
		const model = toSwarmViewModel(
			state({
				view: swarmView(),
				posts: [
					modelPost(1, "coordinator", ["api"], "question", "go"),
					systemPost(2, { kind: "all-idle" }),
					autoReply(3, "api", ["coordinator"], "ok"),
				],
			}),
			context,
		);
		expect(model?.posts.map((post) => post.seq)).toEqual([1, 3]);
	});

	it("lists the workers the end and restart stages ask about", () => {
		const view = swarmView({
			phase: { kind: "paused", reason: "app-restart", at: 1 },
			members: [
				swarmMember("api", {
					unlandedChanges: true,
					unlandedFileCount: 1,
					state: { kind: "paused", unfinishedTurn: true },
					title: "Fix the API",
				}),
				swarmMember("ui", { colorIndex: 1, state: { kind: "paused", unfinishedTurn: false } }),
				swarmMember("gone", { colorIndex: 2, state: { kind: "retired" } }),
				swarmMember("back", {
					colorIndex: 3,
					unlandedChanges: true,
					unlandedFileCount: 2,
					state: { kind: "retired" },
				}),
			],
		});
		expect(swarmUnlandedWorkers(view, context).map((worker) => worker.name)).toEqual(["api", "back"]);
		expect(swarmUnfinishedWorkers(view, context)).toEqual([
			expect.objectContaining({ name: "api", task: "Fix the API" }),
		]);
	});
});
