import { describe, expect, it } from "vitest";
import {
	beginTurn,
	checkSpawn,
	directMessage,
	failTurn,
	finishWaiting,
	type Post,
	routePost,
	spawnWorkers,
	swarmId,
} from "../../src/index.js";
import { generalWorker, Harness, memberName, readonlyWorker, verifier } from "./harness.js";

const repliesTo = (posts: readonly Post[], asker: string) =>
	posts.filter((post) => post.source === "auto-reply" && (post.to as readonly string[]).includes(asker));

describe("spawning workers", () => {
	it("opens the swarm with the first spawn and posts each brief as a question to its worker", () => {
		const h = new Harness();
		const spawned = h.spawn(readonlyWorker("api", "Find the bug"), generalWorker("ui"));
		expect(h.state.swarm?.phase.kind).toBe("running");
		expect(h.state.posts).toMatchObject([
			{ source: "model", author: "coordinator", to: ["api"], intent: "question", text: "Find the bug" },
			{ source: "model", author: "coordinator", to: ["ui"], intent: "question" },
		]);
		expect(spawned.wake).toEqual(["api", "ui"]);
		expect(spawned.spawned.map((s) => s.briefSeq)).toEqual([1, 2]);
	});

	it("gives each worker a fixed color and hive cell in spawn order", () => {
		const h = new Harness({ maxWorkersPerSwarm: 20 });
		h.spawn(...Array.from({ length: 8 }, (_, i) => readonlyWorker(`w${i}`)));
		h.spawn(...Array.from({ length: 8 }, (_, i) => readonlyWorker(`x${i}`)));
		h.spawn(readonlyWorker("late"));
		expect(h.member("w0")).toMatchObject({ colorIndex: 0, hiveSlot: 0 });
		expect(h.member("x7")).toMatchObject({ colorIndex: 15, hiveSlot: 15 });
		expect(h.member("late")).toMatchObject({ colorIndex: 0, hiveSlot: 16 });
	});

	it("refuses the whole call when it would pass the per-swarm total", () => {
		const h = new Harness({ maxWorkersPerSwarm: 3 });
		h.spawn(readonlyWorker("a"), readonlyWorker("b"));
		const result = spawnWorkers(
			h.state,
			{ requestedBy: "coordinator", swarmId: swarmId("s"), workers: [readonlyWorker("c"), readonlyWorker("d")] },
			h.ctx,
		);
		expect(result).toEqual({ ok: false, error: { kind: "total-limit", limit: 3, spawned: 2 } });
		expect(h.state.members.size).toBe(2);
	});

	it("refuses duplicate, reserved and malformed names, and batches outside 1 to 8", () => {
		const h = new Harness();
		h.spawn(readonlyWorker("api"));
		const check = (names: string[]) =>
			checkSpawn(
				h.state,
				"coordinator",
				names.map((name) => ({ name, kind: "readonly" as const })),
				h.ctx,
			);
		expect(check(["api"])).toMatchObject({ ok: false, error: { kind: "duplicate-name" } });
		expect(check(["x", "x"])).toMatchObject({ ok: false, error: { kind: "duplicate-name" } });
		expect(check(["all"])).toMatchObject({ ok: false, error: { kind: "invalid-name", reason: "reserved" } });
		expect(check(["Big"])).toMatchObject({ ok: false, error: { kind: "invalid-name", reason: "invalid" } });
		expect(check([])).toMatchObject({ ok: false, error: { kind: "batch-size" } });
		expect(check(Array.from({ length: 9 }, (_, i) => `n${i}`))).toMatchObject({
			ok: false,
			error: { kind: "batch-size" },
		});
	});

	it("queues workers beyond the active limit and starts them as slots free up", () => {
		const h = new Harness({ maxActiveWorkers: 2 });
		const spawned = h.spawn(readonlyWorker("a"), readonlyWorker("b"), readonlyWorker("c"));
		h.end("coordinator");
		const turns = h.beginAll(spawned.wake);
		expect(turns).toMatchObject({ a: { kind: "started" }, b: { kind: "started" }, c: { kind: "queued" } });
		expect(h.activity("c")).toBe("queued");
		const ended = h.end("a");
		expect(ended.wake).toContain("c");
		expect(h.begin("c")).toMatchObject({ kind: "started" });
	});
});

describe("invariant 1: only the coordinator spawns workers", () => {
	it("refuses a spawn requested by a worker", () => {
		const h = new Harness();
		h.startSwarm(readonlyWorker("api"));
		const result = spawnWorkers(
			h.state,
			{ requestedBy: memberName("api"), swarmId: swarmId("s"), workers: [readonlyWorker("helper")] },
			h.ctx,
		);
		expect(result).toEqual({ ok: false, error: { kind: "not-coordinator" } });
	});
});

describe("invariant 2: a worker starts from its brief and then only sees posts delivered to it", () => {
	it("puts only the brief into a new worker's first turn, then only posts that name it", () => {
		const h = new Harness();
		const spawned = h.spawn(readonlyWorker("api", "Map the API"), readonlyWorker("ui"));
		h.post("coordinator", ["ui"], "inform", "only for ui");
		h.end("coordinator");
		const turns = h.beginAll(spawned.wake);
		expect(turns.api).toMatchObject({ kind: "started", posts: [{ text: "Map the API" }] });
		h.post("ui", ["coordinator"], "inform", "not for api");
		h.post("ui", ["all"], "inform", "for everyone");
		h.end("api");
		h.post("coordinator", ["api"], "question", "follow up");
		const next = h.begin("api");
		expect(
			next.kind === "started" && next.posts.map((post) => (post.source === "model" ? post.text : post.source)),
		).toEqual(["for everyone", "follow up"]);
	});
});

describe("invariant 3: the board is append-only and each post reaches each recipient at most once", () => {
	it("never delivers the same post twice, however often a turn starts", () => {
		const h = new Harness();
		h.startSwarm(readonlyWorker("api"));
		h.end("api");
		h.post("coordinator", ["api"], "inform", "note");
		h.post("coordinator", ["api"], "question", "ask");
		const first = h.begin("api");
		h.end("api");
		h.post("coordinator", ["api"], "question", "again");
		const second = h.begin("api");
		const seen = [first, second].flatMap((turn) =>
			turn.kind === "started" ? turn.posts.map((post) => post.seq) : [],
		);
		expect(new Set(seen).size).toBe(seen.length);
		expect(seen).toHaveLength(3);
	});

	it("produces the same records when a turn start is retried from the same state, so storage can drop the repeat", () => {
		const h = new Harness();
		h.spawn(readonlyWorker("api"));
		const a = beginTurn(h.state, memberName("api"), h.ctx);
		const b = beginTurn(h.state, memberName("api"), h.ctx);
		expect(b.events).toEqual(a.events);
	});

	it("only ever appends posts", () => {
		const h = new Harness();
		h.startSwarm(readonlyWorker("api"), readonlyWorker("ui"));
		const before = h.state.posts;
		h.post("api", ["ui"], "question");
		h.end("ui");
		expect(h.state.posts.slice(0, before.length)).toEqual(before);
		expect(h.state.posts.map((post) => post.seq)).toEqual(h.state.posts.map((_, index) => index + 1));
	});
});

describe("invariant 4: a worker on standby runs no model", () => {
	it("does not start a standby worker that has nothing to do, and an inform alone does not wake it", () => {
		const h = new Harness();
		h.startSwarm(readonlyWorker("api"));
		h.end("api");
		const inform = h.post("coordinator", ["api"], "inform");
		expect(inform.wake).toEqual([]);
		expect(h.begin("api")).toEqual({ kind: "skipped", reason: "nothing-to-do" });
		expect(h.activity("api")).toBe("idle");
	});

	it("does not count workers on standby or waiting against the active limit", () => {
		const h = new Harness({ maxActiveWorkers: 1 });
		const spawned = h.spawn(readonlyWorker("a"), readonlyWorker("b"));
		h.end("coordinator");
		h.beginAll(spawned.wake);
		h.end("a", "started a command", {
			waiting: { kind: "background-command", label: "build", since: h.now, reminded: false },
		});
		expect(h.activity("a")).toBe("waiting");
		expect(h.begin("b")).toMatchObject({ kind: "started" });
	});
});

describe("questions, informs and replies", () => {
	it("opens work and wakes a standby recipient for a question, but not for an inform", () => {
		const h = new Harness();
		h.startSwarm(readonlyWorker("api"), readonlyWorker("ui"));
		h.end("ui");
		const question = h.post("api", ["ui"], "question", "which endpoint?");
		expect(question.wake).toEqual(["ui"]);
		expect(question.deliveries).toEqual([{ recipient: "ui", intent: "question" }]);
		const inform = h.post("api", ["ui"], "inform", "fyi");
		expect(inform.wake).toEqual([]);
	});

	it("queues a question to a busy member and wakes it again when its turn ends", () => {
		const h = new Harness();
		h.startSwarm(readonlyWorker("api"), readonlyWorker("ui"));
		const question = h.post("api", ["ui"], "question");
		expect(question.wake).toEqual([]);
		expect(h.end("ui").wake).toContain("ui");
	});

	it("expands @all to every member still in the swarm, the coordinator included, but not the author", () => {
		const h = new Harness();
		h.startSwarm(readonlyWorker("api"), readonlyWorker("ui"), readonlyWorker("db"));
		const post = h.post("api", ["all"], "inform");
		expect(post.deliveries.map((d) => d.recipient).sort()).toEqual(["coordinator", "db", "ui"]);
		expect(post.post.to).toEqual(["all"]);
	});

	it("refuses posts to unknown or malformed recipients", () => {
		const h = new Harness();
		h.startSwarm(readonlyWorker("api"));
		const post = (to: string[]) =>
			routePost(h.state, { author: memberName("api"), to, intent: "question", text: "x" }, h.ctx);
		expect(post(["ghost"])).toMatchObject({ ok: false, error: { kind: "unknown-recipient" } });
		expect(post(["Not A Name"])).toMatchObject({ ok: false, error: { kind: "invalid-recipient" } });
		expect(post(["api"])).toMatchObject({ ok: false, error: { kind: "no-recipients" } });
	});

	it("posts a worker's final reply to the asker and wakes it, even if the worker already told the asker itself", () => {
		const h = new Harness();
		h.startSwarm(readonlyWorker("api"));
		h.post("api", ["coordinator"], "inform", "almost there");
		const ended = h.end("api", "Here is the full report");
		expect(repliesTo(h.state.posts, "coordinator")).toMatchObject([
			{ author: "api", text: "Here is the full report", outcome: "done" },
		]);
		expect(ended.wake).toContain("coordinator");
	});

	it("replies to every asker of the work a turn finished", () => {
		const h = new Harness();
		h.startSwarm(readonlyWorker("api"), readonlyWorker("ui"), readonlyWorker("db"));
		h.end("api");
		h.post("ui", ["api"], "question");
		h.post("db", ["api"], "question");
		h.begin("api");
		h.end("api", "answer for both");
		const reply = repliesTo(h.state.posts, "ui")[0];
		expect(reply?.to).toEqual(["ui", "db"]);
	});

	it("merges replies that arrive while the coordinator is busy into one wake", () => {
		const h = new Harness();
		h.startSwarm(readonlyWorker("api"), readonlyWorker("ui"));
		h.begin("coordinator");
		expect(h.end("api").wake).not.toContain("coordinator");
		expect(h.end("ui").wake).not.toContain("coordinator");
		expect(h.end("coordinator").wake).toEqual(["coordinator"]);
		const turn = h.begin("coordinator");
		expect(turn.kind === "started" && turn.posts.map((post) => post.source)).toEqual(["auto-reply", "auto-reply"]);
	});

	it("keeps the asker's work open until the question it asked is answered, then replies once with the result", () => {
		const h = new Harness();
		h.startSwarm(readonlyWorker("api"), readonlyWorker("db"));
		h.end("db");
		h.post("api", ["db"], "question", "schema?");
		h.end("api", "asked db, waiting");
		const fromApi = () =>
			repliesTo(h.state.posts, "coordinator").filter(
				(post) => post.source === "auto-reply" && post.author === "api",
			);
		expect(fromApi()).toEqual([]);
		h.begin("db");
		const answered = h.end("db", "schema is X");
		expect(answered.wake).toContain("api");
		h.begin("api");
		h.end("api", "final answer using X");
		expect(fromApi()).toMatchObject([{ text: "final answer using X" }]);
	});

	it("holds a worker's work while its background command runs and picks it up when the command ends", () => {
		const h = new Harness();
		h.startSwarm(readonlyWorker("api"));
		h.end("api", "started", {
			waiting: { kind: "background-command", label: "tests", since: h.now, reminded: false },
		});
		expect(h.activity("api")).toBe("waiting");
		expect(repliesTo(h.state.posts, "coordinator")).toEqual([]);
		const finished = h.apply(finishWaiting(h.state, memberName("api"), h.ctx));
		expect(finished.wake).toEqual(["api"]);
		h.begin("api");
		h.end("api", "tests pass");
		expect(repliesTo(h.state.posts, "coordinator")).toMatchObject([{ text: "tests pass" }]);
	});
});

describe("invariant 5: a question back to whoever triggered the current work goes out as inform", () => {
	it("downgrades the question to the asker only, leaving other recipients' question intact", () => {
		const h = new Harness();
		h.startSwarm(readonlyWorker("api"), readonlyWorker("ui"));
		h.end("ui");
		const post = h.post("api", ["coordinator", "ui"], "question", "should I also fix ui?");
		expect(post.deliveries).toEqual([
			{ recipient: "coordinator", intent: "inform" },
			{ recipient: "ui", intent: "question" },
		]);
		expect(post.wake).toEqual(["ui"]);
	});

	it("lets a worker follow up on a colleague's reply, up to three questions for one piece of work", () => {
		const h = new Harness();
		h.startSwarm(readonlyWorker("api"), readonlyWorker("db"));
		h.end("db");
		for (const text of ["which table?", "and its index?", "is it unique?"]) {
			const asked = h.post("api", ["db"], "question", text);
			expect(asked.deliveries).toEqual([{ recipient: "db", intent: "question" }]);
			expect(asked.wake).toEqual(["db"]);
			h.end("api");
			h.begin("db");
			h.end("db", `answer to ${text}`);
			h.begin("api");
		}
		const echo = h.post("api", ["db"], "question", "thanks, anything else?");
		expect(echo.deliveries).toEqual([{ recipient: "db", intent: "inform" }]);
		expect(echo.wake).toEqual([]);
	});

	it("cuts a worker's question back to the coordinator while it handles the coordinator's brief", () => {
		const h = new Harness();
		h.startSwarm(readonlyWorker("api"));
		const post = h.post("api", ["coordinator"], "question", "which branch?");
		expect(post.deliveries).toEqual([{ recipient: "coordinator", intent: "inform" }]);
		expect(post.wake).toEqual([]);
	});

	it("lets the coordinator send a worker back for another round while integrating its reply", () => {
		const h = new Harness();
		h.startSwarm(readonlyWorker("api"));
		h.end("api", "numbers are from memory");
		h.begin("coordinator");
		const rework = h.post("coordinator", ["api"], "question", "check them against a source");
		expect(rework.deliveries).toEqual([{ recipient: "api", intent: "question" }]);
		expect(rework.wake).toEqual(["api"]);
		h.end("coordinator");
		expect(h.begin("api")).toMatchObject({ kind: "started" });
		// The worker still cannot start an echo from that round.
		expect(h.post("api", ["coordinator"], "question", "ok?").deliveries).toEqual([
			{ recipient: "coordinator", intent: "inform" },
		]);
		h.end("api", "checked");
		expect(repliesTo(h.state.posts, "coordinator")).toMatchObject([
			{ text: "numbers are from memory" },
			{ text: "checked" },
		]);
	});

	it("applies to the coordinator too when it answers a worker's question", () => {
		const h = new Harness();
		h.startSwarm(readonlyWorker("api"), readonlyWorker("ui"));
		h.end("api");
		h.post("ui", ["api"], "question", "which branch do you use?");
		h.begin("api");
		h.post("api", ["coordinator"], "question", "which branch?");
		h.end("api");
		h.begin("coordinator");
		const answer = h.post("coordinator", ["api"], "question", "main; are you sure?");
		expect(answer.deliveries).toEqual([{ recipient: "api", intent: "inform" }]);
		h.end("coordinator", "use main");
		expect(repliesTo(h.state.posts, "api")).toMatchObject([{ author: "coordinator", text: "use main" }]);
	});
});

describe("the user messaging a worker directly", () => {
	it("keeps the message off the board, tells the coordinator without waking it, and sends the reply to the user", () => {
		const h = new Harness();
		h.startSwarm(readonlyWorker("api"));
		h.end("api");
		const message = `Please also check the retry path ${"x".repeat(200)}`;
		const direct = h.ok(directMessage(h.state, { member: memberName("api"), text: message }, h.ctx));
		expect(direct.wake).toEqual(["api"]);
		expect(direct.steer).toBeNull();
		const notice = h.lastPost();
		expect(notice).toMatchObject({ source: "user-directive", to: ["coordinator"], member: "api" });
		expect(notice?.source === "user-directive" && notice.excerpt.length).toBeLessThanOrEqual(80);
		expect(h.state.posts.some((post) => post.source === "model" && post.text === message)).toBe(false);
		const turn = h.begin("api");
		expect(turn).toMatchObject({ kind: "started", directives: [message] });
		const ended = h.end("api", "checked");
		expect(repliesTo(h.state.posts, "user")).toMatchObject([{ author: "api", text: "checked" }]);
		expect(ended.wake).not.toContain("coordinator");
	});

	it("steers a working worker instead of waking it, and that turn's reply also goes to the user", () => {
		const h = new Harness();
		h.startSwarm(readonlyWorker("api"));
		const direct = h.ok(directMessage(h.state, { member: memberName("api"), text: "use v2" }, h.ctx));
		expect(direct.steer).toBe("use v2");
		expect(direct.wake).toEqual([]);
		h.end("api", "done with v2");
		expect(repliesTo(h.state.posts, "user")).toHaveLength(1);
		expect(repliesTo(h.state.posts, "coordinator")).toHaveLength(1);
	});
});

describe("model request failures", () => {
	it("retries twice by default, then fails the work back to the asker and blocks the worker", () => {
		const h = new Harness();
		h.startSwarm(readonlyWorker("api"));
		const fail = () => h.apply(failTurn(h.state, { member: memberName("api"), message: "stream dropped" }, h.ctx));
		expect(fail().retryAfterMs).toBe(1_000);
		expect(h.member("api").activity).toMatchObject({ kind: "working", retry: { used: 1, max: 2 } });
		expect(fail().retryAfterMs).toBe(2_000);
		const exhausted = fail();
		expect(exhausted.retryAfterMs).toBeNull();
		expect(h.member("api").activity).toEqual({
			kind: "blocked",
			reason: { kind: "retry-exhausted", message: "stream dropped" },
		});
		expect(repliesTo(h.state.posts, "coordinator")).toMatchObject([{ outcome: "failed", text: "stream dropped" }]);
		expect(exhausted.wake).toContain("coordinator");
	});

	it("clears the block when the worker takes up its next work", () => {
		const h = new Harness();
		h.startSwarm(readonlyWorker("api"));
		for (let i = 0; i < 3; i += 1) h.apply(failTurn(h.state, { member: memberName("api"), message: "x" }, h.ctx));
		h.begin("coordinator");
		h.post("coordinator", ["api"], "question", "try again");
		h.end("coordinator");
		expect(h.begin("api")).toMatchObject({ kind: "started" });
		expect(h.activity("api")).toBe("working");
	});
});

describe("verifiers", () => {
	it("are ordinary workers with no copy of their own", () => {
		const h = new Harness();
		h.spawn(verifier("check"));
		expect(h.member("check")).toMatchObject({ kind: "verifier", workingCopy: null });
	});
});
