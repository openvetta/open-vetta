import { describe, expect, it } from "vitest";
import {
	CodingAgentSubagentTodoProjection,
	toSubagentSnapshot,
} from "../../src/composition/subagent/todo-progress-projection.js";
import type { CodingAgentSubagentSnapshot } from "../../src/runtime-contracts/index.js";

describe("CodingAgentSubagentTodoProjection", () => {
	it("projects todo progress without changing Runtime snapshots", () => {
		const projection = new CodingAgentSubagentTodoProjection();
		expect(projection.project(snapshot("queued-id"))).not.toHaveProperty("todoProgress");

		expect(projection.update("inspect_repo", [{ status: "done" }, { status: "in_progress" }])).toBe(true);
		expect(projection.project(snapshot("child-id"))).toMatchObject({
			id: "child-id",
			todoProgress: { done: 1, total: 2 },
		});
		expect(toSubagentSnapshot(projection.project(snapshot("child-id")))).not.toHaveProperty("todoProgress");
	});

	it("restores compatible product snapshots and prunes state with finished Runtime tasks", () => {
		const projection = new CodingAgentSubagentTodoProjection();
		const recovered: CodingAgentSubagentSnapshot = {
			...snapshot("child-id"),
			todoProgress: { done: 2, total: 3 },
		};
		projection.restore(recovered);

		expect(projection.project(snapshot("reopened-id")).todoProgress).toEqual({ done: 2, total: 3 });
		projection.prune([]);
		expect(projection.project(snapshot("reopened-id"))).not.toHaveProperty("todoProgress");
	});
});

function snapshot(id: string): CodingAgentSubagentSnapshot {
	return {
		id,
		taskName: "inspect_repo",
		path: "/root/inspect_repo",
		agentType: "general",
		status: "running",
		task: "Inspect repository",
		parentSessionId: "parent",
		startedAt: 1,
		usage: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, costTotal: 0 },
		generation: 0,
	};
}
