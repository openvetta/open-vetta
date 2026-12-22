import type { Member, MemberTodo, SwarmContext, SwarmState, SwarmUsage } from "./model.js";
import type { MemberName } from "./names.js";
import { type SwarmDecision, SwarmTx } from "./transaction.js";

/** Done and total of a todo list; null while there is none. */
export function todoProgressOf(todos: readonly MemberTodo[]): Member["todoProgress"] {
	return todos.length > 0
		? { done: todos.filter(({ status }) => status === "done").length, total: todos.length }
		: null;
}

/** Facts the host observes about a worker while it runs. Absent fields are left as they are. */
export interface MemberProgress {
	readonly member: MemberName;
	/** Cumulative usage of the worker's session. */
	readonly usage?: SwarmUsage;
	/** The worker's whole todo list; its progress is counted from it. */
	readonly todos?: readonly MemberTodo[];
	readonly session?: NonNullable<Member["session"]>;
	/** The worker started a background command. */
	readonly ranBackgroundCommand?: true;
	/** Every path the worker holds in the shared directory; ignored for one with its own copy. */
	readonly claimedPaths?: readonly string[];
}

/** Records a worker's progress. */
export function recordMemberProgress(state: SwarmState, progress: MemberProgress, ctx: SwarmContext): SwarmDecision {
	const tx = new SwarmTx(state, ctx);
	if (!state.members.has(progress.member)) return tx.decision();
	const { claimedPaths } = progress;
	tx.updateMember(progress.member, (m) => ({
		...(claimedPaths && m.kind === "general" && m.workingCopy.kind === "claims"
			? { ...m, workingCopy: { ...m.workingCopy, paths: claimedPaths } }
			: m),
		usage: progress.usage ?? m.usage,
		...(progress.todos ? { todos: progress.todos, todoProgress: todoProgressOf(progress.todos) } : {}),
		session: progress.session ?? m.session,
		ranBackgroundCommand: m.ranBackgroundCommand || progress.ranBackgroundCommand === true,
	}));
	return tx.decision();
}
