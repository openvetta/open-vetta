import { describe, expect, it } from "vitest";
import { toRemoteSwarm } from "./remote-swarm.js";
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
		for (const reason of ["user-stop", "app-restart", "cost-limit"] as const) {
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
