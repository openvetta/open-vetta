import { describe, expect, it } from "vitest";
import {
	endSwarm,
	formatCoordinatorDelivery,
	settleTasksAtEnd,
	spawnWorkers,
	swarmId,
	type TaskChange,
	updateSwarmTasks,
} from "../../src/index.js";
import { Harness, readonlyWorker } from "./harness.js";

const tasksOf = (h: Harness) => (h.state.swarm?.tasks ?? []).map(({ id, worker, status }) => [id, worker, status]);
const update = (h: Harness, ...changes: TaskChange[]) => h.ok(updateSwarmTasks(h.state, changes, h.ctx));

/** api owns two tasks, one task has no owner yet, and docs was named by none. */
function planned(): Harness {
	const h = new Harness();
	const spawned = h.ok(
		spawnWorkers(
			h.state,
			{
				requestedBy: "coordinator",
				swarmId: swarmId("s1"),
				goal: " Move avatars to the new API ",
				tasks: [{ title: "Schema", worker: "api" }, { title: "Endpoints", worker: "@api" }, { title: "Release" }],
				workers: [readonlyWorker("api"), readonlyWorker("docs", "\nUpdate the guide.\nThen the FAQ.")],
			},
			h.ctx,
		),
	);
	h.end("coordinator", "spawned");
	h.beginAll(spawned.wake);
	return h;
}

describe("the swarm's goal and tasks", () => {
	it("keeps the goal and the plan, and gives a worker no task names one from its brief", () => {
		const h = planned();
		expect(h.state.swarm?.goal).toBe("Move avatars to the new API");
		expect(h.state.swarm?.tasks.map(({ title }) => title)).toEqual([
			"Schema",
			"Endpoints",
			"Release",
			"Update the guide.",
		]);
	});

	it("moves a worker's tasks to in progress one at a time, and never marks one done by itself", () => {
		const h = planned();
		expect(tasksOf(h)).toEqual([
			[1, "api", "in_progress"],
			[2, "api", "pending"],
			[3, null, "pending"],
			[4, "docs", "in_progress"],
		]);
		update(h, { id: 1, status: "done" });
		expect(tasksOf(h)[1]).toEqual([2, "api", "in_progress"]);
		h.end("api");
		h.end("docs");
		expect(tasksOf(h).map(([, , status]) => status)).toEqual(["done", "in_progress", "pending", "in_progress"]);
	});

	it("lets the coordinator add, reword, reassign and cancel tasks, numbering new ones on", () => {
		const h = planned();
		update(
			h,
			{ title: "Changelog", worker: "docs" },
			{ id: 3, title: "Ship", worker: "api" },
			{ id: 2, status: "cancelled" },
		);
		expect(h.state.swarm?.tasks.slice(1)).toEqual([
			{ id: 2, title: "Endpoints", worker: "api", status: "cancelled" },
			{ id: 3, title: "Ship", worker: "api", status: "pending" },
			{ id: 4, title: "Update the guide.", worker: "docs", status: "in_progress" },
			{ id: 5, title: "Changelog", worker: "docs", status: "pending" },
		]);
	});

	it.each<[TaskChange, string]>([
		[{ id: 9, status: "done" }, "unknown-task"],
		[{ title: "x", worker: "nobody" }, "unknown-worker"],
		[{ status: "done" }, "empty-task-title"],
	])("refuses %o and changes nothing", (change, kind) => {
		const h = planned();
		const result = updateSwarmTasks(h.state, [{ id: 1, status: "done" }, change], h.ctx);
		expect(result).toMatchObject({ ok: false, error: { kind } });
		expect(tasksOf(h)[0]).toEqual([1, "api", "in_progress"]);
	});

	it("settles open tasks when the coordinator ends the swarm, except those it names", () => {
		const h = planned();
		update(h, { id: 2, status: "cancelled" });
		h.apply(settleTasksAtEnd(h.state, [3], h.ctx));
		expect(tasksOf(h).map(([, , status]) => status)).toEqual(["done", "cancelled", "pending", "done"]);
	});

	it("leaves open tasks open when the user ends the swarm, and refuses changes afterwards", () => {
		const h = planned();
		h.ok(endSwarm(h.state, h.ctx));
		expect(tasksOf(h)[0]).toEqual([1, "api", "in_progress"]);
		expect(updateSwarmTasks(h.state, [{ id: 1, status: "done" }], h.ctx)).toMatchObject({
			error: { kind: "no-swarm" },
		});
	});

	it("adds later workers' tasks to the plan and keeps the goal unless a new one is given", () => {
		const h = planned();
		h.spawn(readonlyWorker("qa", "Check it."));
		expect(h.state.swarm?.goal).toBe("Move avatars to the new API");
		expect(h.state.swarm?.tasks.at(-1)).toEqual({ id: 5, title: "Check it.", worker: "qa", status: "pending" });
	});

	it("repeats the plan to the coordinator with every delivery", () => {
		const text = formatCoordinatorDelivery(planned().state, [], { now: 1 });
		expect(text).toContain("Goal: Move avatars to the new API");
		expect(text).toContain("- #1 [in_progress] Schema (@api)");
	});
});
