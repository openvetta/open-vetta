import { pauseInto } from "./lifecycle.js";
import type { Member, SwarmContext, SwarmState, SwarmUsage } from "./model.js";
import type { MemberName } from "./names.js";
import { swarmUsage } from "./queries.js";
import { type SwarmDecision, SwarmTx } from "./transaction.js";

/** Facts the host observes about a worker while it runs. Absent fields are left as they are. */
export interface MemberProgress {
	readonly member: MemberName;
	/** Cumulative usage of the worker's session. */
	readonly usage?: SwarmUsage;
	readonly todoProgress?: Member["todoProgress"];
	readonly session?: NonNullable<Member["session"]>;
	/** The worker started a background command. */
	readonly ranBackgroundCommand?: true;
}

/**
 * Records a worker's progress. When the swarm's spend crosses the user's pause
 * line, the swarm pauses exactly as if the user had pressed stop. After the user
 * resumes, the next pause comes one more limit later.
 */
export function recordMemberProgress(state: SwarmState, progress: MemberProgress, ctx: SwarmContext): SwarmDecision {
	const tx = new SwarmTx(state, ctx);
	if (!state.members.has(progress.member)) return tx.decision();
	tx.updateMember(progress.member, (m) => ({
		...m,
		usage: progress.usage ?? m.usage,
		todoProgress: progress.todoProgress === undefined ? m.todoProgress : progress.todoProgress,
		session: progress.session ?? m.session,
		ranBackgroundCommand: m.ranBackgroundCommand || progress.ranBackgroundCommand === true,
	}));
	checkCostLimitInto(tx);
	return tx.decision();
}

/** Pauses a running swarm whose spend reached the next pause line. */
export function checkCostLimit(state: SwarmState, ctx: SwarmContext): SwarmDecision {
	const tx = new SwarmTx(state, ctx);
	checkCostLimitInto(tx);
	return tx.decision();
}

function checkCostLimitInto(tx: SwarmTx): void {
	const limit = tx.ctx.limits.costPauseLimit;
	const swarm = tx.state.swarm;
	if (limit === null || swarm?.phase.kind !== "running") return;
	const spent = swarmUsage(tx.state).costTotal;
	const line = (swarm.costPausedAt ?? 0) + limit;
	if (spent < line) return;
	tx.updateSwarm({ costPausedAt: spent });
	pauseInto(tx, "cost-limit");
}
