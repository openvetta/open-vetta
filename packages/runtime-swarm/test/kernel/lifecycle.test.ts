import { describe, expect, it } from "vitest";
import {
	applySwarmEvent,
	beginTurn,
	checkStuck,
	completeTurn,
	directMessage,
	EMPTY_SWARM_STATE,
	endSwarm,
	failTurn,
	foldSwarmEvents,
	formatCoordinatorDelivery,
	isCoordinatorReadOnly,
	pauseSwarm,
	prepareLanding,
	prepareRemoval,
	recordCopyContent,
	recordDiscardRestored,
	recordLandingOutcome,
	recordLandingUndone,
	recoverAfterRestart,
	resumeSwarm,
	retireWorker,
	routePost,
	spawnWorkers,
	swarmId,
	swarmSummary,
	unlandedMembers,
} from "../../src/index.js";
import { generalWorker, Harness, memberName, readonlyWorker, verifier } from "./harness.js";

const api = memberName("api");
const ui = memberName("ui");

/** A general worker `ui` that changed its copy, plus a read-only `api`, both still running. */
function withChanges() {
	const h = new Harness();
	h.startSwarm(generalWorker("ui"), readonlyWorker("api"));
	return h;
}

function finishWithChanges(h: Harness, hash = "changed-1") {
	h.end("ui", "ui is ready to land", { copy: { hash: hash, files: 1 } });
}

describe("invariant 7: a pause stops everything and loses nothing", () => {
	for (const reason of ["user-stop", "app-restart", "cost-limit"] as const) {
		it(`interrupts every running worker and the coordinator on ${reason}, and retires or discards nothing`, () => {
			const h = withChanges();
			h.end("ui", "partial", { copy: { hash: "half-done", files: 1 } });
			h.post("coordinator", ["ui"], "inform", "keep going");
			h.begin("coordinator");
			const paused = h.apply(pauseSwarm(h.state, reason, h.ctx));
			expect([...paused.interrupt].sort()).toEqual(["api", "coordinator"]);
			expect(h.state.swarm?.phase).toMatchObject({ kind: "paused", reason });
			expect(h.member("api")).toMatchObject({ activity: { kind: "idle" }, unfinishedTurn: true });
			expect(h.member("ui").workingCopy).toMatchObject({ version: { hash: "half-done" } });
			expect([...h.state.members.values()].some((m) => m.activity.kind === "retired")).toBe(false);
			expect(h.state.landings.size).toBe(0);
		});
	}

	it("ends the process tree of a worker waiting on a background command", () => {
		const h = withChanges();
		h.end("api", "running", { waiting: { kind: "background-command", label: "e2e", since: h.now, reminded: false } });
		const paused = h.apply(pauseSwarm(h.state, "user-stop", h.ctx));
		expect(paused.interrupt).toContain("api");
		expect(h.member("api")).toMatchObject({ activity: { kind: "idle" }, unfinishedTurn: true });
	});

	it("delivers nothing, retries nothing and starts nothing while paused", () => {
		const h = withChanges();
		h.end("api");
		h.apply(pauseSwarm(h.state, "user-stop", h.ctx));
		const post = h.ok(
			routePost(h.state, { author: "coordinator", to: ["api"], intent: "question", text: "x" }, h.ctx),
		);
		expect(post.wake).toEqual([]);
		expect(beginTurn(h.state, api, h.ctx).turn).toEqual({ kind: "skipped", reason: "not-running" });
		expect(failTurn(h.state, { member: ui, message: "boom" }, h.ctx)).toMatchObject({
			events: [],
			retryAfterMs: null,
		});
		expect(checkStuck(h.state, h.ctx).events).toEqual([]);
		expect(directMessage(h.state, { member: api, text: "hi" }, h.ctx)).toMatchObject({ ok: false });
	});

	it("ignores a turn end reported after the pause interrupted that turn", () => {
		const h = withChanges();
		h.apply(pauseSwarm(h.state, "user-stop", h.ctx));
		expect(completeTurn(h.state, { participant: ui, finalText: "late" }, h.ctx).events).toEqual([]);
	});
});

describe("resuming", () => {
	it("on the user's next message voids everything left over from before the pause, wakes nobody, and keeps the board", () => {
		const h = withChanges();
		h.end("api");
		h.apply(pauseSwarm(h.state, "user-stop", h.ctx));
		const posts = h.state.posts.length;
		const resumed = h.apply(resumeSwarm(h.state, "redirect", h.ctx));
		expect(h.state.swarm?.phase.kind).toBe("running");
		expect(resumed.wake).toEqual([]);
		expect([...h.state.deliveries.values()].filter((d) => d.status === "pending")).toEqual([]);
		expect([...h.state.works.values()].filter((w) => w.status === "pending" || w.status === "active")).toEqual([]);
		expect(h.state.posts).toHaveLength(posts);
		expect(h.begin("ui")).toEqual({ kind: "skipped", reason: "nothing-to-do" });
	});

	it("on Continue picks every unfinished turn back up", () => {
		const h = withChanges();
		h.apply(pauseSwarm(h.state, "app-restart", h.ctx));
		const resumed = h.apply(resumeSwarm(h.state, "continue", h.ctx));
		expect([...resumed.wake].sort()).toEqual(["api", "ui"]);
		expect(h.begin("ui")).toMatchObject({ kind: "started", resumesUnfinishedTurn: true });
		expect(h.member("ui").unfinishedTurn).toBe(false);
	});
});

describe("app restart", () => {
	it("pauses a running swarm, marks the workers that were mid-turn, and keeps their queued posts", () => {
		const h = withChanges();
		h.end("api");
		h.post("coordinator", ["api"], "inform", "queued for later");
		const recovered = h.apply(recoverAfterRestart(h.state, h.ctx));
		expect(recovered.interrupt).toEqual([]);
		expect(recovered.wake).toEqual([]);
		expect(h.state.swarm?.phase).toMatchObject({ kind: "paused", reason: "app-restart" });
		expect(h.member("ui").unfinishedTurn).toBe(true);
		expect(h.member("api").unfinishedTurn).toBe(false);
		const pending = [...h.state.deliveries.values()].filter((d) => d.status === "pending");
		expect(pending).toContainEqual(expect.objectContaining({ recipient: "api", wakes: false }));
		expect(pending).toContainEqual(expect.objectContaining({ recipient: "coordinator", wakes: true }));
	});

	it("is the same run once or twice", () => {
		const h = withChanges();
		h.apply(recoverAfterRestart(h.state, h.ctx));
		expect(recoverAfterRestart(h.state, h.ctx).events).toEqual([]);
	});

	it("leaves a user's pause reason alone", () => {
		const h = withChanges();
		h.apply(pauseSwarm(h.state, "user-stop", h.ctx));
		h.apply(recoverAfterRestart(h.state, h.ctx));
		expect(h.state.swarm?.phase).toMatchObject({ kind: "paused", reason: "user-stop" });
	});
});

describe("invariant 9: only the coordinator lands changes", () => {
	it("refuses a landing requested by a worker", () => {
		const h = withChanges();
		finishWithChanges(h);
		expect(prepareLanding(h.state, { requestedBy: ui, member: ui })).toEqual({
			ok: false,
			error: { kind: "not-coordinator" },
		});
		expect(prepareLanding(h.state, { requestedBy: "coordinator", member: ui })).toEqual({
			ok: true,
			copyId: "copy-ui",
		});
	});

	it("waits for the worker to stand by, and refuses workers without a copy", () => {
		const h = withChanges();
		expect(prepareLanding(h.state, { requestedBy: "coordinator", member: ui })).toMatchObject({
			ok: false,
			error: { kind: "worker-busy" },
		});
		expect(prepareLanding(h.state, { requestedBy: "coordinator", member: api })).toMatchObject({
			ok: false,
			error: { kind: "no-working-copy" },
		});
	});
});

describe("invariant 10: conflicts stay in the worker's copy", () => {
	it("records no landing for a conflicted sync and asks the worker to resolve it", () => {
		const h = withChanges();
		finishWithChanges(h);
		const conflicted = h.apply(
			recordLandingOutcome(
				h.state,
				{ member: ui, outcome: { status: "conflicted", files: ["a.ts", "b.ts"] } },
				h.ctx,
			),
		);
		expect(h.state.landings.size).toBe(0);
		expect(h.member("ui").activity).toEqual({
			kind: "blocked",
			reason: { kind: "sync-conflict", files: ["a.ts", "b.ts"] },
		});
		expect(h.lastPost()).toMatchObject({ source: "system", to: ["ui"], notice: { kind: "sync-conflict" } });
		expect(conflicted.wake).toEqual(["ui"]);
		expect(h.begin("ui")).toMatchObject({ kind: "started" });
		h.end("ui", "resolved", { copy: { hash: "resolved", files: 1 } });
		const reply = h.state.posts.at(-1);
		expect(reply).toMatchObject({ source: "auto-reply", to: ["coordinator"], text: "resolved" });
		expect(prepareRemoval(h.state, { requestedBy: "coordinator", member: ui }, h.ctx)).toMatchObject({
			ok: false,
			error: { kind: "changes-need-decision" },
		});
	});

	it("writes nothing for a retry", () => {
		const h = withChanges();
		finishWithChanges(h);
		const retry = recordLandingOutcome(h.state, { member: ui, outcome: { status: "retry", files: ["a.ts"] } }, h.ctx);
		expect(retry.events).toEqual([]);
	});
});

describe("landing records", () => {
	const land = (h: Harness, landingId = "landing-1") =>
		h.apply(
			recordLandingOutcome(
				h.state,
				{ member: ui, outcome: { status: "landed", files: ["a.ts"], landingId, copyHash: "after-landing" } },
				h.ctx,
			),
		);

	it("marks a landing unverified when no verifier spoke about the copy's current content", () => {
		const h = withChanges();
		finishWithChanges(h);
		land(h);
		expect(h.state.landings.get("landing-1")).toMatchObject({
			kind: "landed",
			member: "ui",
			files: ["a.ts"],
			verified: false,
			verdictOutdated: false,
			status: "applied",
		});
		expect(prepareRemoval(h.state, { requestedBy: "coordinator", member: ui }, h.ctx)).toMatchObject({
			ok: true,
			copyAction: "none",
		});
	});

	it("marks it verified after a verifier named the worker, until the copy changes again", () => {
		const h = withChanges();
		finishWithChanges(h, "v1");
		h.begin("coordinator");
		h.spawn(verifier("check"));
		h.end("coordinator");
		h.begin("check");
		h.end("check", "@ui looks good, tests pass");
		expect(prepareLanding(h.state, { requestedBy: "coordinator", member: ui }).ok).toBe(true);
		land(h);
		expect(h.state.landings.get("landing-1")?.kind === "landed" && h.state.landings.get("landing-1")).toMatchObject({
			verified: true,
		});

		h.post("coordinator", ["ui"], "question", "one more change");
		h.begin("ui");
		h.end("ui", "changed again", { copy: { hash: "v2", files: 1 } });
		land(h, "landing-2");
		expect(h.state.landings.get("landing-2")).toMatchObject({ verified: false });
	});

	it("tells a verdict the worker's changes outran from one about changes that already landed", () => {
		const h = withChanges();
		finishWithChanges(h, "v1");
		h.begin("coordinator");
		h.spawn(verifier("check"));
		h.end("coordinator");
		h.begin("check");
		h.end("check", "@ui looks good");
		h.post("coordinator", ["ui"], "question", "one more change");
		h.begin("ui");
		h.end("ui", "changed", { copy: { hash: "v2", files: 1 } });
		land(h);
		expect(h.state.landings.get("landing-1")).toMatchObject({ verified: false, verdictOutdated: true });

		h.post("coordinator", ["ui"], "question", "and another");
		h.begin("ui");
		h.end("ui", "changed", { copy: { hash: "v3", files: 1 } });
		land(h, "landing-2");
		expect(h.state.landings.get("landing-2")).toMatchObject({ verified: false, verdictOutdated: false });
	});

	it("voids a verdict when the copy changes outside its owner's turn, as when the verifier edits it", () => {
		const h = withChanges();
		finishWithChanges(h, "v1");
		h.begin("coordinator");
		h.spawn(verifier("check"));
		h.end("coordinator");
		h.begin("check");
		h.end("check", "@ui looks good, tests pass");
		// Measured after the verifier's turn: it left the copy different from what it judged.
		h.apply(recordCopyContent(h.state, { member: ui, content: { hash: "v1-touched-by-check", files: 1 } }, h.ctx));
		land(h);
		expect(h.state.landings.get("landing-1")).toMatchObject({ verified: false });

		// The same content measured again changes nothing; a fresh verdict counts again.
		const again = recordCopyContent(h.state, { member: ui, content: { hash: "after-landing", files: 1 } }, h.ctx);
		expect(again.events).toEqual([]);
		h.post("coordinator", ["ui"], "question", "one more change");
		h.begin("ui");
		h.end("ui", "changed again", { copy: { hash: "v2", files: 1 } });
		h.post("coordinator", ["check"], "question", "check again");
		h.begin("check");
		h.end("check", "@ui still good");
		land(h, "landing-2");
		expect(h.state.landings.get("landing-2")).toMatchObject({ verified: true });
	});

	it("makes undone changes wait to land again", () => {
		const h = withChanges();
		finishWithChanges(h);
		land(h);
		h.apply(recordLandingUndone(h.state, "landing-1", h.ctx));
		expect(h.state.landings.get("landing-1")).toMatchObject({ status: "undone" });
		expect(prepareRemoval(h.state, { requestedBy: "coordinator", member: ui }, h.ctx)).toMatchObject({
			ok: false,
			error: { kind: "changes-need-decision" },
		});
	});
});

describe("invariant 6: a worker retires only after its changes landed or were snapshotted and discarded", () => {
	it("asks whether to land or discard, and refuses to retire over unlanded changes", () => {
		const h = withChanges();
		finishWithChanges(h);
		expect(prepareRemoval(h.state, { requestedBy: "coordinator", member: ui }, h.ctx)).toMatchObject({
			ok: false,
			error: { kind: "changes-need-decision", name: "ui" },
		});
		expect(retireWorker(h.state, { member: ui, disposition: { kind: "clean" } }, h.ctx)).toEqual({
			ok: false,
			error: { kind: "unlanded-changes", name: "ui" },
		});
		expect(
			retireWorker(
				h.state,
				{ member: ui, disposition: { kind: "discarded", landingId: "d1", snapshotRef: "" } },
				h.ctx,
			),
		).toEqual({ ok: false, error: { kind: "no-snapshot" } });
	});

	it("records a discard that can be restored from the landing records", () => {
		const h = withChanges();
		finishWithChanges(h);
		expect(
			h.ok(prepareRemoval(h.state, { requestedBy: "coordinator", member: ui, changes: "discard" }, h.ctx))
				.copyAction,
		).toBe("discard");
		h.ok(
			retireWorker(
				h.state,
				{ member: ui, disposition: { kind: "discarded", landingId: "d1", snapshotRef: "refs/snap/ui" } },
				h.ctx,
			),
		);
		expect(h.activity("ui")).toBe("retired");
		expect(h.state.landings.get("d1")).toMatchObject({
			kind: "discarded",
			member: "ui",
			snapshotRef: "refs/snap/ui",
			status: "discarded",
		});
		expect(h.state.posts.some((p) => p.source === "system" && p.notice.kind === "discarded")).toBe(true);
		h.apply(recordDiscardRestored(h.state, "d1", h.ctx));
		expect(h.state.landings.get("d1")).toMatchObject({ status: "restored" });
	});

	describe("when the user restores a retired worker's discarded changes", () => {
		/** @ui is discarded while @api keeps the swarm open; the user then restores the changes. */
		function restored() {
			const h = withChanges();
			finishWithChanges(h);
			h.ok(
				retireWorker(
					h.state,
					{ member: ui, disposition: { kind: "discarded", landingId: "d1", snapshotRef: "snap" } },
					h.ctx,
				),
			);
			return h;
		}

		it("the coordinator may land them, the worker stays retired, and nothing is waiting before the restore", () => {
			const h = restored();
			expect(prepareLanding(h.state, { requestedBy: "coordinator", member: ui })).toMatchObject({
				ok: false,
				error: { kind: "retired-member" },
			});
			expect(unlandedMembers(h.state)).toEqual([]);
			h.apply(recordDiscardRestored(h.state, "d1", h.ctx));
			expect(prepareLanding(h.state, { requestedBy: "coordinator", member: ui })).toMatchObject({ ok: true });
			expect(h.activity("ui")).toBe("retired");
			expect(unlandedMembers(h.state)).toEqual(["ui"]);
			expect(swarmSummary(h.state)).toMatchObject({ workers: 1, unlandedChanges: 1 });
			expect(formatCoordinatorDelivery(h.state, [], { now: 0 })).toContain("@ui (general): retired; restored");
			// Restoring twice changes nothing.
			const again = recordDiscardRestored(h.state, "d1", h.ctx);
			expect(again.events).toEqual([]);
		});

		it("lands once, then nothing waits and a second landing is refused", () => {
			const h = restored();
			h.apply(recordDiscardRestored(h.state, "d1", h.ctx));
			h.apply(
				recordLandingOutcome(
					h.state,
					{ member: ui, outcome: { status: "landed", files: ["a.ts"], landingId: "l1", copyHash: "x" } },
					h.ctx,
				),
			);
			expect(h.state.landings.get("l1")).toMatchObject({ kind: "landed", member: "ui", status: "applied" });
			expect(unlandedMembers(h.state)).toEqual([]);
			expect(prepareLanding(h.state, { requestedBy: "coordinator", member: ui })).toMatchObject({ ok: false });
			expect(h.activity("ui")).toBe("retired");
		});

		it("is listed when the swarm ends, and the swarm ends once it is landed or discarded again", () => {
			for (const disposition of [
				{ kind: "clean" },
				{ kind: "discarded", landingId: "d2", snapshotRef: "snap" },
			] as const) {
				const h = restored();
				h.apply(recordDiscardRestored(h.state, "d1", h.ctx));
				expect(h.ok(endSwarm(h.state, h.ctx))).toMatchObject({ outcome: "needs-user-choice", unlanded: ["ui"] });
				if (disposition.kind === "clean") {
					h.apply(
						recordLandingOutcome(
							h.state,
							{ member: ui, outcome: { status: "landed", files: ["a.ts"], landingId: "l1", copyHash: "x" } },
							h.ctx,
						),
					);
				}
				expect(h.ok(retireWorker(h.state, { member: ui, disposition }, h.ctx)).swarmEnded).toBe(true);
				expect(h.state.swarm?.phase.kind).toBe("ended");
				// A discarded-again copy can be restored from the same record once more.
				if (disposition.kind === "discarded") {
					expect(h.state.landings.get("d1")).toMatchObject({ status: "discarded" });
				}
			}
		});

		it("keeps the swarm open when the last live worker leaves while restored changes wait", () => {
			const h = restored();
			h.apply(recordDiscardRestored(h.state, "d1", h.ctx));
			const left = h.ok(retireWorker(h.state, { member: api, disposition: { kind: "clean" } }, h.ctx));
			expect(left.swarmEnded).toBe(false);
			expect(h.state.swarm?.phase.kind).toBe("running");
		});

		it("replays to the same state from the persisted events", () => {
			const h = restored();
			h.apply(recordDiscardRestored(h.state, "d1", h.ctx));
			const replayed = foldSwarmEvents(h.log);
			expect(unlandedMembers(replayed)).toEqual(["ui"]);
			expect(replayed.landings.get("d1")).toMatchObject({ status: "restored" });
		});
	});

	it("retires a worker whose changes all landed", () => {
		const h = withChanges();
		finishWithChanges(h);
		h.apply(
			recordLandingOutcome(
				h.state,
				{ member: ui, outcome: { status: "landed", files: ["a.ts"], landingId: "l1", copyHash: "x" } },
				h.ctx,
			),
		);
		expect(h.ok(retireWorker(h.state, { member: ui, disposition: { kind: "clean" } }, h.ctx)).swarmEnded).toBe(false);
	});
});

describe("removing workers", () => {
	it("only the coordinator removes workers (invariant 1)", () => {
		const h = withChanges();
		expect(prepareRemoval(h.state, { requestedBy: api, member: ui }, h.ctx)).toEqual({
			ok: false,
			error: { kind: "not-coordinator" },
		});
	});

	it("interrupts a running worker before its copy is handled", () => {
		const h = withChanges();
		const plan = h.ok(prepareRemoval(h.state, { requestedBy: "coordinator", member: api }, h.ctx));
		expect(plan.interrupt).toEqual(["api"]);
		expect(h.activity("api")).toBe("idle");
	});

	it("fails work it owed other workers back to them, but drops the coordinator's own brief quietly", () => {
		const h = withChanges();
		h.end("api");
		h.post("ui", ["api"], "question", "what is the schema?");
		const retired = h.ok(retireWorker(h.state, { member: api, disposition: { kind: "clean" } }, h.ctx));
		const replies = h.state.posts.filter(
			(p) => p.source === "auto-reply" && p.author === "api" && p.outcome === "failed",
		);
		expect(replies).toMatchObject([{ to: ["ui"] }]);
		expect(retired.wake).not.toContain("coordinator");
		expect(
			routePost(h.state, { author: "coordinator", to: ["api"], intent: "inform", text: "x" }, h.ctx),
		).toMatchObject({
			ok: false,
			error: { kind: "retired-recipient" },
		});
	});

	it("keeps a retired worker's name taken for the rest of the swarm", () => {
		const h = withChanges();
		h.end("api");
		h.ok(retireWorker(h.state, { member: api, disposition: { kind: "clean" } }, h.ctx));
		const again = spawnWorkers(
			h.state,
			{ requestedBy: "coordinator", swarmId: swarmId("s"), workers: [readonlyWorker("api")] },
			h.ctx,
		);
		expect(again).toMatchObject({ ok: false, error: { kind: "duplicate-name" } });
	});
});

describe("invariant 11: the coordinator is read-only while any worker is in the swarm", () => {
	it("follows from the roster, and the last retirement ends the swarm and restores the session", () => {
		const h = new Harness();
		expect(isCoordinatorReadOnly(h.state)).toBe(false);
		h.startSwarm(readonlyWorker("api"), readonlyWorker("db"));
		expect(isCoordinatorReadOnly(h.state)).toBe(true);
		h.end("api");
		h.end("db");
		h.ok(retireWorker(h.state, { member: api, disposition: { kind: "clean" } }, h.ctx));
		expect(isCoordinatorReadOnly(h.state)).toBe(true);
		const last = h.ok(retireWorker(h.state, { member: memberName("db"), disposition: { kind: "clean" } }, h.ctx));
		expect(last.swarmEnded).toBe(true);
		expect(h.state.swarm?.phase.kind).toBe("ended");
		expect(isCoordinatorReadOnly(h.state)).toBe(false);
	});

	it("opens a fresh swarm with the next spawn after one ended", () => {
		const h = new Harness();
		h.startSwarm(readonlyWorker("api"));
		h.end("api");
		h.ok(endSwarm(h.state, h.ctx));
		h.now += 1;
		h.spawn(readonlyWorker("api"));
		expect(h.state.swarm?.phase.kind).toBe("running");
		expect(h.state.posts.map((p) => p.seq)).toEqual([1]);
		expect(isCoordinatorReadOnly(h.state)).toBe(true);
		expect(foldSwarmEvents(h.log)).toEqual(h.state);
	});
});

describe("ending the swarm", () => {
	it("retires everyone at once when nothing is waiting to land, without cutting off the coordinator's turn", () => {
		const h = new Harness();
		h.startSwarm(readonlyWorker("api"), generalWorker("ui"));
		h.begin("coordinator");
		const ended = h.ok(endSwarm(h.state, h.ctx));
		expect(ended.outcome).toBe("ended");
		expect([...ended.interrupt].sort()).toEqual(["api", "ui"]);
		expect(h.state.swarm?.phase.kind).toBe("ended");
		expect([...h.state.members.values()].every((m) => m.activity.kind === "retired")).toBe(true);
	});

	it("waits for the user's choice when changes have not landed, then ends after the last one is handled", () => {
		const h = withChanges();
		finishWithChanges(h);
		const ending = h.ok(endSwarm(h.state, h.ctx));
		expect(ending).toMatchObject({ outcome: "needs-user-choice", unlanded: ["ui"] });
		expect(h.state.swarm?.phase.kind).toBe("ending");
		expect(h.activity("api")).toBe("retired");
		expect(h.activity("ui")).toBe("idle");
		const done = h.ok(
			retireWorker(
				h.state,
				{ member: ui, disposition: { kind: "discarded", landingId: "d1", snapshotRef: "snap" } },
				h.ctx,
			),
		);
		expect(done.swarmEnded).toBe(true);
		expect(h.state.swarm?.phase.kind).toBe("ended");
	});
});

describe("replaying the persisted log", () => {
	it("rebuilds exactly the live state, whether folded at once, applied one by one, or replayed twice", () => {
		const h = withChanges();
		h.post("api", ["ui"], "question", "what changed?");
		finishWithChanges(h);
		h.begin("ui");
		h.end("ui", "answered", { copy: { hash: "changed-2", files: 1 } });
		h.apply(failTurn(h.state, { member: api, message: "dropped" }, h.ctx));
		h.apply(pauseSwarm(h.state, "user-stop", h.ctx));
		h.apply(resumeSwarm(h.state, "redirect", h.ctx));
		h.apply(
			recordLandingOutcome(
				h.state,
				{ member: ui, outcome: { status: "landed", files: ["a.ts"], landingId: "l1", copyHash: "c" } },
				h.ctx,
			),
		);
		h.ok(endSwarm(h.state, h.ctx));

		expect(foldSwarmEvents(h.log)).toEqual(h.state);
		expect(h.log.reduce(applySwarmEvent, EMPTY_SWARM_STATE)).toEqual(h.state);
		expect(foldSwarmEvents([...h.log, ...h.log])).toEqual(h.state);
		const half = Math.floor(h.log.length / 2);
		expect(foldSwarmEvents(h.log.slice(half), foldSwarmEvents(h.log.slice(0, half)))).toEqual(h.state);
	});
});
