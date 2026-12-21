import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import {
	COORDINATOR_CLIP_CHARS,
	failTurn,
	formatCoordinatorDelivery,
	formatWorkerDelivery,
	mayExcludeExternalCost,
	pauseSwarm,
	queryBoard,
	recordLandingOutcome,
	recordLandingUndone,
	recordMemberProgress,
	retireWorker,
	rosterLines,
	spawnWorkers,
	swarmId,
	swarmSummary,
	unlandedFileCount,
	unlandedMembers,
	userVisibleState,
} from "../../src/index.js";
import { generalWorker, Harness, memberName, readonlyWorker } from "./harness.js";

const visible = (h: Harness, name: string) => {
	const phase = h.state.swarm?.phase;
	if (!phase) throw new Error("no swarm");
	return userVisibleState(h.member(name), phase);
};

describe("user-visible worker state (ui.md)", () => {
	it("folds the internal states into working, waiting, idle, queued, blocked and retired", () => {
		const h = new Harness({ maxActiveWorkers: 2 });
		h.startSwarm(readonlyWorker("w"), readonlyWorker("t"), readonlyWorker("q"));
		expect(visible(h, "w")).toEqual({ kind: "working", retry: null });
		expect(visible(h, "q")).toEqual({ kind: "queued" });
		h.apply(failTurn(h.state, { member: memberName("w"), message: "x" }, h.ctx));
		expect(visible(h, "w")).toEqual({ kind: "working", retry: { used: 1, max: 2 } });
		const wait = { kind: "background-command", label: "e2e", since: h.now, reminded: false } as const;
		h.end("t", "started", { waiting: wait });
		expect(visible(h, "t")).toEqual({ kind: "waiting", wait });
		h.apply(failTurn(h.state, { member: memberName("w"), message: "x" }, h.ctx));
		h.apply(failTurn(h.state, { member: memberName("w"), message: "x" }, h.ctx));
		expect(visible(h, "w")).toEqual({ kind: "blocked", reason: { kind: "retry-exhausted", message: "x" } });
		h.begin("q");
		h.end("q");
		expect(visible(h, "q")).toEqual({ kind: "idle" });
		h.ok(retireWorker(h.state, { member: memberName("q"), disposition: { kind: "clean" } }, h.ctx));
		expect(visible(h, "q")).toEqual({ kind: "retired" });
	});

	it("shows every worker still in the swarm as paused while the swarm is paused, noting who was cut short", () => {
		const h = new Harness();
		h.startSwarm(readonlyWorker("a"), readonlyWorker("b"));
		h.end("b");
		h.apply(pauseSwarm(h.state, "user-stop", h.ctx));
		expect(visible(h, "a")).toEqual({ kind: "paused", unfinishedTurn: true });
		expect(visible(h, "b")).toEqual({ kind: "paused", unfinishedTurn: false });
	});
});

describe("roster and summary", () => {
	it("lists workers still in the swarm in spawn order, with unlanded changes and spend", () => {
		const h = new Harness();
		h.startSwarm(generalWorker("ui"), readonlyWorker("api"), readonlyWorker("old"));
		h.end("ui", "ready", { copy: { hash: "changed", files: 1 } });
		h.end("old");
		h.ok(retireWorker(h.state, { member: memberName("old"), disposition: { kind: "clean" } }, h.ctx));
		h.apply(
			recordMemberProgress(
				h.state,
				{ member: memberName("api"), usage: { input: 1, output: 1, cacheRead: 0, cacheWrite: 0, costTotal: 0.4 } },
				h.ctx,
			),
		);
		expect(
			rosterLines(h.state).map((line) => [line.name, line.state.kind, line.unlandedChanges, line.costTotal]),
		).toEqual([
			["ui", "idle", true, 0],
			["api", "working", false, 0.4],
		]);
		expect(unlandedMembers(h.state)).toEqual(["ui"]);
		expect(swarmSummary(h.state)).toMatchObject({
			phase: "running",
			workers: 2,
			busy: 1,
			blocked: 0,
			unlandedChanges: 1,
		});
	});

	it("drops a worker's unlanded mark once its changes land", () => {
		const h = new Harness();
		h.startSwarm(generalWorker("ui"));
		h.end("ui", "ready", { copy: { hash: "changed", files: 1 } });
		h.apply(
			recordLandingOutcome(
				h.state,
				{
					member: memberName("ui"),
					outcome: { status: "landed", files: ["a"], landingId: "l1", copyHash: "after" },
				},
				h.ctx,
			),
		);
		expect(rosterLines(h.state)[0]?.unlandedChanges).toBe(false);
	});
});

describe("what the UI counts", () => {
	it("counts the files each copy would land, and none once they landed", () => {
		const h = new Harness();
		h.startSwarm(generalWorker("ui"));
		const ui = memberName("ui");
		expect(unlandedFileCount(h.member("ui"))).toBe(0);
		h.end("ui", "ready", { copy: { hash: "changed", files: 3 } });
		expect(unlandedFileCount(h.member("ui"))).toBe(3);
		h.apply(
			recordLandingOutcome(
				h.state,
				{ member: ui, outcome: { status: "landed", files: ["a", "b", "c"], landingId: "l1", copyHash: "after" } },
				h.ctx,
			),
		);
		expect(unlandedFileCount(h.member("ui"))).toBe(0);
		// Undone, the landing's files wait again, whether or not the host measured the copy.
		h.apply(recordLandingUndone(h.state, "l1", h.ctx));
		expect(unlandedFileCount(h.member("ui"))).toBe(3);
	});

	it("flags the spend as possibly missing an external agent's once any worker ran a background command", () => {
		const h = new Harness();
		h.startSwarm(generalWorker("ui"), readonlyWorker("api"));
		expect(mayExcludeExternalCost(h.state)).toBe(false);
		h.apply(recordMemberProgress(h.state, { member: memberName("api"), ranBackgroundCommand: true }, h.ctx));
		h.apply(recordMemberProgress(h.state, { member: memberName("api"), todoProgress: null }, h.ctx));
		expect(mayExcludeExternalCost(h.state)).toBe(true);
	});

	it("keeps the tool call that opened the swarm, not the ones that grew it", () => {
		const h = new Harness();
		h.ok(
			spawnWorkers(
				h.state,
				{
					requestedBy: "coordinator",
					swarmId: swarmId("s1"),
					originToolCallId: "call-1",
					workers: [readonlyWorker("a")],
				},
				h.ctx,
			),
		);
		h.ok(
			spawnWorkers(
				h.state,
				{
					requestedBy: "coordinator",
					swarmId: swarmId("s2"),
					originToolCallId: "call-2",
					workers: [readonlyWorker("b")],
				},
				h.ctx,
			),
		);
		expect(h.state.swarm?.originToolCallId).toBe("call-1");
	});
});

describe("text delivered to the coordinator", () => {
	it("starts with the roster and the swarm's spend, so the coordinator knows who is still around after compaction", () => {
		const h = new Harness();
		h.startSwarm(readonlyWorker("api"));
		const text = formatCoordinatorDelivery(h.state, [], { now: h.now });
		expect(text).toContain("<swarm_roster");
		expect(text).toContain("@api (readonly): working");
		expect(text).toContain('spent="$0.00"');
	});

	it(`cuts a long reply at ${COORDINATOR_CLIP_CHARS} characters and points to board_read for the full post`, () => {
		const h = new Harness();
		h.startSwarm(readonlyWorker("api"));
		const full = `${"a".repeat(COORDINATOR_CLIP_CHARS)}TAIL`;
		h.end("api", full);
		const reply = h.state.posts.at(-1);
		if (!reply) throw new Error("no reply");
		const text = formatCoordinatorDelivery(h.state, [reply], { now: h.now });
		expect(text).toContain("a".repeat(COORDINATOR_CLIP_CHARS));
		expect(text).not.toContain("TAIL");
		expect(text).toContain(`board_read for post #${reply.seq}`);
		expect(reply.source === "auto-reply" && reply.text).toBe(full);
		expect(queryBoard(h.state, { from: "api" }).posts[0]).toBe(reply);
	});

	it("leaves a reply at the limit whole", () => {
		const h = new Harness();
		h.startSwarm(readonlyWorker("api"));
		h.end("api", "b".repeat(COORDINATOR_CLIP_CHARS));
		const reply = h.state.posts.at(-1);
		if (!reply) throw new Error("no reply");
		expect(formatCoordinatorDelivery(h.state, [reply], { now: h.now })).not.toContain("board_read");
	});

	it("gives workers their posts and the user's direct messages uncut", () => {
		const h = new Harness();
		const spawned = h.spawn(readonlyWorker("api", "x".repeat(10_000)));
		const turn = h.begin(spawned.wake[0] ?? "api");
		if (turn.kind !== "started") throw new Error("not started");
		const text = formatWorkerDelivery(turn.posts, ["also check y"]);
		expect(text).toContain("x".repeat(10_000));
		expect(text).toContain("<user_message>\nalso check y\n</user_message>");
	});
});

describe("board queries (board_read)", () => {
	function board() {
		const h = new Harness();
		h.startSwarm(readonlyWorker("api"), readonlyWorker("ui"));
		for (let i = 0; i < 30; i += 1) h.post("api", ["ui"], "inform", `note ${i}`);
		h.post("ui", ["coordinator"], "inform", "Found the BUG");
		return h;
	}

	it("returns the latest 20 posts by default, oldest first, and says more lie before them", () => {
		const page = queryBoard(board().state, {});
		expect(page.posts).toHaveLength(20);
		expect(page.hasMore).toBe(true);
		const seqs = page.posts.map((post) => post.seq);
		expect(seqs).toEqual([...seqs].sort((a, b) => a - b));
		expect(seqs.at(-1)).toBe(33);
	});

	it("pages forward from a seq and backward before one", () => {
		const h = board();
		expect(queryBoard(h.state, { afterSeq: 30, limit: 5 }).posts.map((p) => p.seq)).toEqual([31, 32, 33]);
		expect(queryBoard(h.state, { beforeSeq: 5, limit: 2 }).posts.map((p) => p.seq)).toEqual([3, 4]);
	});

	it("filters by author, mention and case-insensitive text, and caps the page at 100", () => {
		const h = board();
		expect(queryBoard(h.state, { from: "@ui" }).posts.map((p) => p.seq)).toEqual([33]);
		expect(queryBoard(h.state, { mentions: "coordinator" }).posts.map((p) => p.seq)).toEqual([33]);
		expect(queryBoard(h.state, { query: "bug" }).posts.map((p) => p.seq)).toEqual([33]);
		expect(queryBoard(h.state, { limit: 1_000 }).posts).toHaveLength(33);
		expect(queryBoard(h.state, { from: "coordinator", limit: 1_000 }).posts.map((p) => p.seq)).toEqual([1, 2]);
	});
});

describe("invariant 8: the core names no external agent", () => {
	it("has no external agent's name or permission-skipping flag anywhere in its source", () => {
		const root = fileURLToPath(new URL("../../src", import.meta.url));
		const files = (dir: string): string[] =>
			readdirSync(dir).flatMap((entry) => {
				const path = join(dir, entry);
				return statSync(path).isDirectory() ? files(path) : [path];
			});
		const forbidden = /claude|codex|gemini|\bagy\b|\bpi\b|dangerously|--yolo/i;
		const hits = files(root).filter((file) => forbidden.test(readFileSync(file, "utf8")));
		expect(hits).toEqual([]);
	});
});
