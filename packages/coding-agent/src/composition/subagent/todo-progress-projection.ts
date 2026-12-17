import type { SubagentSnapshot } from "@vetta/runtime-subagents";
import type { CodingAgentSubagentSnapshot, CodingAgentSubagentTodoProgress } from "../../runtime-contracts/index.js";

/**
 * Todo 子代理投影的唯一状态所有者。
 *
 * 调度器只维护 Subagent 生命周期；该产品投影通过稳定 taskName 关联 queued 临时身份、
 * Child Session 真正身份和恢复后的快照。
 */
export class CodingAgentSubagentTodoProjection {
	private readonly progressByTaskName = new Map<string, CodingAgentSubagentTodoProgress>();

	restore(snapshot: CodingAgentSubagentSnapshot): void {
		if (snapshot.todoProgress) {
			this.progressByTaskName.set(snapshot.taskName, { ...snapshot.todoProgress });
		}
	}

	update(taskName: string, items: readonly { readonly status: string }[]): boolean {
		const next = {
			done: items.filter(({ status }) => status === "done").length,
			total: items.length,
		};
		const previous = this.progressByTaskName.get(taskName);
		if (previous?.done === next.done && previous.total === next.total) return false;
		this.progressByTaskName.set(taskName, next);
		return true;
	}

	project(snapshot: SubagentSnapshot): CodingAgentSubagentSnapshot {
		const { status } = snapshot;
		if (status === "standby") {
			throw new Error(`Subagent "${snapshot.taskName}" is on standby, which ordinary subagents never enter`);
		}
		const todoProgress = this.progressByTaskName.get(snapshot.taskName);
		return {
			...snapshot,
			status,
			usage: { ...snapshot.usage },
			...(todoProgress ? { todoProgress: { ...todoProgress } } : {}),
		};
	}

	projectAll(snapshots: readonly SubagentSnapshot[]): readonly CodingAgentSubagentSnapshot[] {
		return snapshots.map((snapshot) => this.project(snapshot));
	}

	prune(snapshots: readonly SubagentSnapshot[]): void {
		const retained = new Set(snapshots.map(({ taskName }) => taskName));
		for (const taskName of this.progressByTaskName.keys()) {
			if (!retained.has(taskName)) this.progressByTaskName.delete(taskName);
		}
	}
}

export function toSubagentSnapshot(snapshot: CodingAgentSubagentSnapshot): SubagentSnapshot {
	const { todoProgress: _todoProgress, ...base } = snapshot;
	return { ...base, usage: { ...base.usage } };
}
