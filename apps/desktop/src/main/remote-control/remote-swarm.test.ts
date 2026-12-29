import { describe, expect, it } from "vitest";
import { toRemotePost, toRemoteSwarm, toRemoteSwarmDetail } from "./remote-swarm.js";
import { swarmMember, swarmView } from "./remote-swarm.testing.js";

describe("toRemoteSwarm", () => {
	it("gives the phone each member's state, todo progress and spend in dispatch order", () => {
		const view = swarmView(
			[
				swarmMember(
					"api",
					0,
					{ kind: "working", retry: { used: 1, max: 2 } },
					{ todoProgress: { done: 2, total: 5 }, costTotal: 0.4 },
				),
				swarmMember("ui", 1, {
					kind: "waiting",
					wait: { kind: "background-command", label: "claude -p", since: 1000, reminded: false },
				}),
				swarmMember("docs", 2, {
					kind: "waiting",
					wait: { kind: "browser-profile", profileId: "p1", since: 2000 },
				}),
				swarmMember("merge", 3, { kind: "blocked", reason: { kind: "sync-conflict", files: ["a.ts", "b.ts"] } }),
				swarmMember("fetch", 4, { kind: "blocked", reason: { kind: "retry-exhausted", message: "HTTP 529" } }),
				swarmMember("lint", 5, { kind: "working", retry: null }),
				swarmMember("old", 6, { kind: "retired" }),
				swarmMember("next", 7, { kind: "queued" }),
				swarmMember("rest", 8, { kind: "idle" }),
			],
			{ kind: "running" },
			1.27,
			{ mayExcludeExternalCost: true, unlandedFileCount: 3 },
		);

		expect(toRemoteSwarm(view)).toEqual({
			phase: "running",
			costTotal: 1.27,
			mayExcludeExternalCost: true,
			unlandedFileCount: 3,
			members: [
				{
					name: "api",
					colorIndex: 0,
					state: { kind: "working", retry: { used: 1, max: 2 } },
					todo: { done: 2, total: 5 },
					costTotal: 0.4,
				},
				{
					name: "ui",
					colorIndex: 1,
					state: { kind: "waiting", on: "command", label: "claude -p", since: 1000 },
					costTotal: 0,
				},
				{ name: "docs", colorIndex: 2, state: { kind: "waiting", on: "browser", since: 2000 }, costTotal: 0 },
				{
					name: "merge",
					colorIndex: 3,
					state: { kind: "blocked", reason: "sync-conflict", files: 2 },
					costTotal: 0,
				},
				{ name: "fetch", colorIndex: 4, state: { kind: "blocked", reason: "request-failed" }, costTotal: 0 },
				{ name: "lint", colorIndex: 5, state: { kind: "working" }, costTotal: 0 },
				{ name: "old", colorIndex: 6, state: { kind: "retired" }, costTotal: 0 },
				{ name: "next", colorIndex: 7, state: { kind: "queued" }, costTotal: 0 },
				{ name: "rest", colorIndex: 8, state: { kind: "idle" }, costTotal: 0 },
			],
		});
	});

	it("keeps record files, working copies and error text on the desktop", () => {
		const view = swarmView([
			swarmMember("fetch", 0, {
				kind: "blocked",
				reason: { kind: "retry-exhausted", message: "token sk-123 leaked" },
			}),
		]);
		const wire = JSON.stringify(toRemoteSwarm(view));
		expect(wire).not.toContain("/sessions/");
		expect(wire).not.toContain("git-worktree");
		expect(wire).not.toContain("sk-123");
	});

	it("says why a swarm paused, so the phone can tell a stop from a decision waiting on the desktop", () => {
		const member = swarmMember("api", 0, { kind: "paused", unfinishedTurn: true });
		for (const reason of ["user-stop", "app-restart"] as const) {
			expect(toRemoteSwarm(swarmView([member], { kind: "paused", reason, at: 5 }))).toMatchObject({
				phase: "paused",
				pauseReason: reason,
				members: [{ state: { kind: "paused" } }],
			});
		}
		expect(toRemoteSwarm(swarmView([member], { kind: "ending", at: 5 }))).toMatchObject({ phase: "ending" });
		expect(toRemoteSwarm(swarmView([member]))).not.toHaveProperty("pauseReason");
	});

	it("reports no swarm once it has ended", () => {
		expect(toRemoteSwarm(null)).toBeNull();
		expect(toRemoteSwarm(swarmView([], { kind: "ended", at: 9 }))).toBeNull();
	});
});

describe("toRemoteSwarmDetail", () => {
	const landed = (id: string, at: number, files: string[], extra: Record<string, unknown> = {}) =>
		({
			kind: "landed",
			id,
			rev: 1,
			member: "api",
			files,
			verified: false,
			verdictOutdated: false,
			at,
			status: "applied",
			...extra,
		}) as never;

	it("gives the panel an ended swarm, its landings and what each member was for", () => {
		const view = swarmView(
			[
				swarmMember(
					"api",
					0,
					{ kind: "paused", unfinishedTurn: true },
					{
						title: "预订接口",
						todos: [{ content: "建表", status: "done" }],
						unlandedFileCount: 2,
						workingCopy: { kind: "claims", paths: ["src/api"] },
					},
				),
				swarmMember("next", 1, { kind: "queued" }, { sessionFile: null, kind: "verifier" }),
			],
			{ kind: "ended", at: 9 },
			1,
			{
				goal: "在线预订",
				landings: [
					landed("l1", 1, ["a.ts"], { verified: true }),
					landed("l2", 2, ["b.ts"], { verdictOutdated: true, status: "undone" }),
					{
						kind: "discarded",
						id: "d1",
						rev: 1,
						member: "api",
						snapshotRef: "refs/x",
						at: 3,
						status: "discarded",
					},
				] as never,
				earlierSwarms: [{ swarmId: "s0", startedAt: 1, endedAt: 2, goal: null, tasks: [], workerCount: 1 }],
			},
		);
		const remote = toRemoteSwarmDetail(view);
		expect(remote).toMatchObject({
			phase: "ended",
			members: [
				{
					name: "api",
					detail: {
						kind: "general",
						title: "预订接口",
						todos: [{ content: "建表", status: "done" }],
						unlandedFiles: 2,
						sharedPaths: ["src/api"],
						hasRecord: true,
						unfinished: true,
					},
				},
				{ name: "next", detail: { kind: "verifier", hasRecord: false, unfinished: false } },
			],
			detail: {
				goal: "在线预订",
				queen: "standby",
				landings: [
					{ id: "l1", kind: "landed", verdict: "verified", reverted: false, files: ["a.ts"], fileCount: 1 },
					{ id: "l2", kind: "landed", verdict: "outdated", reverted: true },
					{ id: "d1", kind: "discarded", verdict: "none", reverted: false, files: [], fileCount: 0 },
				],
				earlier: [{ swarmId: "s0", startedAt: 1, endedAt: 2 }],
			},
		});
		const wire = JSON.stringify(remote);
		expect(wire).not.toContain("/sessions/");
		expect(wire).not.toContain("refs/x");
		expect(toRemoteSwarmDetail(null)).toBeNull();
	});

	it("keeps the newest landings' files when there are too many to send on every change", () => {
		const files = (count: number) => Array.from({ length: count }, (_, index) => `f${index}.ts`);
		const view = swarmView([], { kind: "running" }, 0, {
			landings: [landed("old", 1, files(500)), landed("new", 2, files(400))],
		});
		const landings = toRemoteSwarmDetail(view)?.detail?.landings ?? [];
		expect(landings.map((landing) => [landing.id, landing.files.length, landing.fileCount])).toEqual([
			["old", 200, 500],
			["new", 400, 400],
		]);
	});
});

describe("toRemotePost", () => {
	const post = (extra: Record<string, unknown>) => toRemotePost({ seq: 4, at: 40, ...extra } as never);

	it("tells messages, replies and board events apart, and leaves out the queen's own reminders", () => {
		expect(post({ source: "model", author: "api", to: ["all"], intent: "question", text: "?" })).toEqual({
			seq: 4,
			at: 40,
			kind: "message",
			from: "api",
			to: ["all"],
			intent: "question",
			text: "?",
		});
		expect(
			post({ source: "auto-reply", author: "api", to: ["user"], workIds: [], outcome: "done", text: "ok" }),
		).toMatchObject({ kind: "message", intent: "reply" });
		expect(post({ source: "user-directive", to: ["coordinator"], member: "api", excerpt: "快点" })).toMatchObject({
			kind: "event",
			event: "directive",
			worker: "api",
			excerpt: "快点",
		});
		const system = (notice: unknown) => post({ source: "system", to: ["coordinator"], notice });
		expect(
			system({
				kind: "landed",
				member: "api",
				landingId: "l1",
				files: ["a", "b"],
				verified: true,
				verdictOutdated: false,
			}),
		).toMatchObject({ event: "landed", worker: "api", files: 2, verdict: "verified" });
		expect(system({ kind: "sync-conflict", member: "api", files: ["a"] })).toMatchObject({
			event: "conflict",
			files: 1,
		});
		expect(system({ kind: "retired", member: "api" })).toMatchObject({ event: "retired" });
		expect(system({ kind: "all-idle" })).toBeNull();
		expect(system({ kind: "long-command", member: "api", label: "x", since: 1 })).toBeNull();
	});
});
