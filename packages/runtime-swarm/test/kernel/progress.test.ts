import { describe, expect, it } from "vitest";
import { recordMemberProgress, resumeSwarm, type SwarmUsage, swarmSummary } from "../../src/index.js";
import { Harness, memberName, readonlyWorker } from "./harness.js";

const spent = (costTotal: number): SwarmUsage => ({ input: 100, output: 10, cacheRead: 0, cacheWrite: 0, costTotal });

const THREE_TODOS = [
	{ content: "read", status: "done" },
	{ content: "write", status: "in_progress" },
	{ content: "test", status: "pending" },
] as const;

describe("worker progress and spend", () => {
	it("sums every worker's usage into the swarm's spend, retired workers included", () => {
		const h = new Harness();
		h.startSwarm(readonlyWorker("api"), readonlyWorker("ui"));
		h.apply(
			recordMemberProgress(h.state, { member: memberName("api"), usage: spent(0.5), todos: THREE_TODOS }, h.ctx),
		);
		h.apply(recordMemberProgress(h.state, { member: memberName("ui"), usage: spent(0.25) }, h.ctx));
		expect(swarmSummary(h.state).usage).toEqual({
			input: 200,
			output: 20,
			cacheRead: 0,
			cacheWrite: 0,
			costTotal: 0.75,
		});
		expect(h.member("api")).toMatchObject({ todoProgress: { done: 1, total: 3 }, todos: THREE_TODOS });
	});

	it("does nothing to the swarm when the pause line is off", () => {
		const h = new Harness();
		h.startSwarm(readonlyWorker("api"));
		h.apply(recordMemberProgress(h.state, { member: memberName("api"), usage: spent(1_000) }, h.ctx));
		expect(h.state.swarm?.phase.kind).toBe("running");
	});
});

describe("the spend pause line (invariant 7)", () => {
	it("pauses the swarm like a stop once spend reaches the line", () => {
		const h = new Harness({ costPauseLimit: 2 });
		h.startSwarm(readonlyWorker("api"), readonlyWorker("ui"));
		const under = h.apply(recordMemberProgress(h.state, { member: memberName("api"), usage: spent(1.5) }, h.ctx));
		expect(under.interrupt).toEqual([]);
		const over = h.apply(recordMemberProgress(h.state, { member: memberName("ui"), usage: spent(0.6) }, h.ctx));
		expect(h.state.swarm?.phase).toMatchObject({ kind: "paused", reason: "cost-limit" });
		expect([...over.interrupt].sort()).toEqual(["api", "ui"]);
		expect([...h.state.members.values()].map((m) => m.activity.kind)).toEqual(["idle", "idle"]);
	});

	it("lets the swarm run on after the user resumes, and stops it again one more limit later", () => {
		const h = new Harness({ costPauseLimit: 2 });
		h.startSwarm(readonlyWorker("api"));
		h.apply(recordMemberProgress(h.state, { member: memberName("api"), usage: spent(2.1) }, h.ctx));
		h.apply(resumeSwarm(h.state, "redirect", h.ctx));
		h.apply(recordMemberProgress(h.state, { member: memberName("api"), usage: spent(4) }, h.ctx));
		expect(h.state.swarm?.phase.kind).toBe("running");
		h.apply(recordMemberProgress(h.state, { member: memberName("api"), usage: spent(4.1) }, h.ctx));
		expect(h.state.swarm?.phase).toMatchObject({ kind: "paused", reason: "cost-limit" });
	});
});
