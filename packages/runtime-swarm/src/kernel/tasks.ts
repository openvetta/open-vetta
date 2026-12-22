import type { SwarmContext, SwarmState, SwarmTask, SwarmTaskStatus } from "./model.js";
import type { MemberName } from "./names.js";
import { type SwarmDecision, type SwarmResult, SwarmTx } from "./transaction.js";

/** A task title made from a brief is cut here. */
const TITLE_CHARS = 80;

/** The coordinator adds a task (no `id`) or changes one; absent fields stay as they are. */
export interface TaskChange {
	readonly id?: number;
	readonly title?: string;
	/** Who does it; null hands it back to nobody. */
	readonly worker?: string | null;
	readonly status?: SwarmTaskStatus;
}

export type TaskError =
	| { readonly kind: "no-swarm" }
	| { readonly kind: "unknown-task"; readonly id: number }
	| { readonly kind: "unknown-worker"; readonly name: string }
	| { readonly kind: "empty-task-title" };

const isOpen = (task: SwarmTask) => task.status === "pending" || task.status === "in_progress";

/** Applies the changes to the swarm's task list, or reports the first one that cannot be. */
export function changeTasksInto(tx: SwarmTx, changes: readonly TaskChange[]): TaskError | null {
	const tasks = [...tx.swarm.tasks];
	for (const change of changes) {
		const worker = change.worker?.replace(/^@/, "") as MemberName | null | undefined;
		if (worker && !tx.state.members.has(worker)) return { kind: "unknown-worker", name: worker };
		const title = change.title?.trim();
		if (title === "" || (change.id === undefined && !title)) return { kind: "empty-task-title" };
		if (change.id === undefined) {
			const id = tasks.reduce((max, task) => Math.max(max, task.id), 0) + 1;
			tasks.push({ id, title: title as string, worker: worker ?? null, status: change.status ?? "pending" });
			continue;
		}
		const index = tasks.findIndex((task) => task.id === change.id);
		const current = tasks[index];
		if (!current) return { kind: "unknown-task", id: change.id };
		tasks[index] = {
			id: current.id,
			title: title ?? current.title,
			worker: worker === undefined ? current.worker : worker,
			status: change.status ?? current.status,
		};
	}
	tx.updateSwarm({ tasks });
	return null;
}

/** A working worker is on one task at a time: its first pending one starts when none of its own is in progress. */
export function startNextTaskInto(tx: SwarmTx, worker: MemberName): void {
	const tasks = tx.swarm.tasks;
	if (tasks.some((task) => task.worker === worker && task.status === "in_progress")) return;
	const next = tasks.find((task) => task.worker === worker && task.status === "pending");
	if (!next) return;
	tx.updateSwarm({ tasks: tasks.map((task) => (task === next ? { ...task, status: "in_progress" } : task)) });
}

/** The task a worker gets when the coordinator listed none for it: its title, or the start of its brief. */
export function taskTitleFromBrief(title: string | undefined, brief: string): string {
	const line = title?.trim() || (brief.split("\n").find((candidate) => candidate.trim() !== "") ?? "").trim();
	return line.length > TITLE_CHARS ? `${line.slice(0, TITLE_CHARS - 1)}…` : line;
}

/** The coordinator plans the swarm's tasks and says which are done: a worker finishing its turn does not. */
export function updateSwarmTasks(
	state: SwarmState,
	changes: readonly TaskChange[],
	ctx: SwarmContext,
): SwarmResult<{ readonly tasks: readonly SwarmTask[] }, TaskError> {
	const phase = state.swarm?.phase.kind;
	if (phase === undefined || phase === "ended") return { ok: false, error: { kind: "no-swarm" } };
	const tx = new SwarmTx(state, ctx);
	const error = changeTasksInto(tx, changes);
	if (error) return { ok: false, error };
	for (const member of tx.state.members.values())
		if (member.activity.kind === "working") startNextTaskInto(tx, member.name);
	return { ok: true, ...tx.decision(), tasks: tx.swarm.tasks };
}

/**
 * The coordinator ends the swarm because the work is done, so every open task counts as done except those
 * it names. A swarm the user ends keeps its open tasks open.
 */
export function settleTasksAtEnd(state: SwarmState, unfinished: readonly number[], ctx: SwarmContext): SwarmDecision {
	const tx = new SwarmTx(state, ctx);
	const phase = state.swarm?.phase.kind;
	const tasks = state.swarm?.tasks ?? [];
	if (phase === undefined || phase === "ended") return tx.decision();
	if (!tasks.some((task) => isOpen(task) && !unfinished.includes(task.id))) return tx.decision();
	tx.updateSwarm({
		tasks: tasks.map((task) => (isOpen(task) && !unfinished.includes(task.id) ? { ...task, status: "done" } : task)),
	});
	return tx.decision();
}
