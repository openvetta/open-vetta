import { describe, expect, it } from "vitest";
import { checkStuck, failTurn, LONG_COMMAND_REMINDER_MS, type Post } from "../../src/index.js";
import { Harness, memberName, readonlyWorker } from "./harness.js";

const idleNotices = (posts: readonly Post[]) =>
	posts.filter((post) => post.source === "system" && post.notice.kind === "all-idle");

/** Two workers that answered the coordinator, which then read the replies and ended its turn. */
function allAnswered() {
	const h = new Harness();
	h.startSwarm(readonlyWorker("api"), readonlyWorker("ui"));
	h.end("api");
	h.end("ui");
	h.begin("coordinator");
	return h;
}

describe("stuck detection", () => {
	it("wakes the coordinator once when every worker is idle and nothing is left to deliver", () => {
		const h = allAnswered();
		const ended = h.end("coordinator", "thinking about it");
		expect(ended.wake).toEqual(["coordinator"]);
		expect(idleNotices(h.state.posts)).toHaveLength(1);
		const turn = h.begin("coordinator");
		expect(turn).toMatchObject({ kind: "started", posts: [{ source: "system", notice: { kind: "all-idle" } }] });
		h.end("coordinator", "still thinking");
		expect(h.apply(checkStuck(h.state, h.ctx)).wake).toEqual([]);
		expect(idleNotices(h.state.posts)).toHaveLength(1);
	});

	it("tells the coordinator again only after new work was handed out", () => {
		const h = allAnswered();
		h.end("coordinator");
		h.begin("coordinator");
		h.post("coordinator", ["api"], "inform", "noted");
		h.end("coordinator");
		expect(idleNotices(h.state.posts)).toHaveLength(1);
		h.begin("coordinator");
		h.post("coordinator", ["ui"], "question", "one more thing");
		h.end("coordinator");
		h.begin("ui");
		h.end("ui");
		h.begin("coordinator");
		h.end("coordinator");
		expect(idleNotices(h.state.posts)).toHaveLength(2);
	});

	it("does not count a waiting worker as idle", () => {
		const h = new Harness();
		h.startSwarm(readonlyWorker("api"), readonlyWorker("ui"));
		h.end("api", "started the build", {
			waiting: { kind: "background-command", label: "build", since: h.now, reminded: false },
		});
		h.end("ui");
		h.begin("coordinator");
		expect(h.end("coordinator").wake).toEqual([]);
		expect(idleNotices(h.state.posts)).toHaveLength(0);
	});

	it("waits while the coordinator runs or a post would still wake someone", () => {
		const h = allAnswered();
		expect(h.apply(checkStuck(h.state, h.ctx)).wake).toEqual([]);
		h.end("coordinator");
		h.begin("coordinator");
		expect(h.post("coordinator", ["api"], "question").wake).toEqual(["api"]);
		// The host has not started api's turn yet: its question is still pending.
		expect(h.end("coordinator").wake).toEqual([]);
		expect(idleNotices(h.state.posts)).toHaveLength(1);
	});

	it("is not held off by an inform that would never wake anyone", () => {
		const h = allAnswered();
		h.post("coordinator", ["api"], "inform", "fyi");
		expect(h.end("coordinator").wake).toEqual(["coordinator"]);
	});

	it("counts a blocked worker as idle, since only the coordinator can unblock it", () => {
		const h = new Harness();
		h.startSwarm(readonlyWorker("api"));
		for (let i = 0; i < 3; i += 1) h.apply(failTurn(h.state, { member: memberName("api"), message: "x" }, h.ctx));
		expect(h.activity("api")).toBe("blocked");
		h.begin("coordinator");
		expect(h.end("coordinator").wake).toEqual(["coordinator"]);
	});
});

describe("long background commands", () => {
	const waiting = (since: number) => ({
		kind: "background-command" as const,
		label: "integration tests",
		since,
		reminded: false,
	});

	it("tells the coordinator once after 30 minutes, without waking it or stopping the command", () => {
		const h = new Harness();
		h.startSwarm(readonlyWorker("api"));
		h.end("api", "running tests", { waiting: waiting(h.now) });
		h.now += LONG_COMMAND_REMINDER_MS - 1;
		expect(h.apply(checkStuck(h.state, h.ctx)).events).toEqual([]);
		h.now += 1;
		const reminded = h.apply(checkStuck(h.state, h.ctx));
		expect(reminded.wake).toEqual([]);
		expect(reminded.interrupt).toEqual([]);
		expect(h.lastPost()).toMatchObject({
			source: "system",
			to: ["coordinator"],
			notice: { kind: "long-command", member: "api", label: "integration tests" },
		});
		expect(h.activity("api")).toBe("waiting");
		h.now += LONG_COMMAND_REMINDER_MS;
		expect(h.apply(checkStuck(h.state, h.ctx)).events).toEqual([]);
	});
});
