import { automaticRetryDelay, claimRetry, type RetryBudget } from "../retry-budget.js";
import type { CopyContent, Post, SwarmContext, SwarmState, WaitReason, Work } from "./model.js";
import { withCopy } from "./model.js";
import type { Asker, MemberName, Participant } from "./names.js";
import {
	findPost,
	hasOpenChild,
	lastSeq,
	needsTurn,
	pendingDeliveries,
	workingWorkerCount,
	worksOf,
} from "./queries.js";
import { superviseInto } from "./supervision.js";
import { startNextTaskInto } from "./tasks.js";
import type { SwarmDecision } from "./transaction.js";
import { SwarmTx } from "./transaction.js";

export type TurnStart =
	| {
			readonly kind: "started";
			/** Posts delivered into this turn's context, in seq order; each is delivered exactly once. */
			readonly posts: readonly Post[];
			/** The user's direct messages this turn takes up. */
			readonly directives: readonly string[];
			/** The member's previous turn was cut short; this turn picks it up. */
			readonly resumesUnfinishedTurn: boolean;
	  }
	/** No free slot; the member starts when a slot frees up. */
	| { readonly kind: "queued" }
	| { readonly kind: "skipped"; readonly reason: "already-working" | "nothing-to-do" | "not-running" | "unknown" };

/**
 * Starts a participant's turn at a turn boundary: hands over every pending post
 * (appended to its context, never rewriting it) and takes up its pending work.
 * A worker on standby starts only when it has something to do and a slot is free.
 * The coordinator's turns are also started by the user, so it always may start;
 * it just receives nothing while the swarm is paused.
 */
export function beginTurn(
	state: SwarmState,
	participant: Participant,
	ctx: SwarmContext,
): SwarmDecision & { readonly turn: TurnStart } {
	const tx = new SwarmTx(state, ctx);
	const skip = (reason: Extract<TurnStart, { kind: "skipped" }>["reason"]) => ({
		...tx.decision(),
		turn: { kind: "skipped", reason } as const,
	});
	const swarm = state.swarm;
	if (!swarm || swarm.phase.kind === "ended") return skip("not-running");
	const running = swarm.phase.kind === "running";

	if (participant === "coordinator") {
		if (swarm.coordinator.kind === "working") return skip("already-working");
		const taken = running ? takePending(tx, participant) : { posts: [], directives: [], integrating: [] };
		tx.updateSwarm({ coordinator: { kind: "working", integrating: taken.integrating } });
		return { ...tx.decision(), turn: { kind: "started", ...pick(taken), resumesUnfinishedTurn: false } };
	}

	const member = state.members.get(participant);
	if (!member || member.activity.kind === "retired") return skip("unknown");
	if (member.activity.kind === "working") return skip("already-working");
	if (!running) return skip("not-running");
	if (!needsTurn(state, participant)) {
		if (member.activity.kind === "queued")
			tx.updateMember(participant, (m) => ({ ...m, activity: { kind: "idle" } }));
		return skip("nothing-to-do");
	}
	if (workingWorkerCount(state) >= ctx.limits.maxActiveWorkers) {
		if (member.activity.kind !== "queued") {
			tx.updateMember(participant, (m) => ({ ...m, activity: { kind: "queued" } }));
		}
		return { ...tx.decision(), turn: { kind: "queued" } };
	}
	const taken = takePending(tx, participant);
	tx.updateMember(participant, (m) => ({
		...m,
		activity: { kind: "working", integrating: taken.integrating, retry: null },
		unfinishedTurn: false,
	}));
	startNextTaskInto(tx, participant);
	return {
		...tx.decision(),
		turn: { kind: "started", ...pick(taken), resumesUnfinishedTurn: member.unfinishedTurn },
	};
}

function pick(taken: { posts: Post[]; directives: string[] }) {
	return { posts: taken.posts, directives: taken.directives };
}

function takePending(tx: SwarmTx, participant: Participant) {
	const posts: Post[] = [];
	const integrating: Participant[] = [];
	for (const delivery of pendingDeliveries(tx.state, participant)) {
		const post = findPost(tx.state, delivery.seq);
		tx.settleDelivery(delivery, "delivered");
		if (!post) continue;
		posts.push(post);
		if (post.source === "auto-reply" && !integrating.includes(post.author)) integrating.push(post.author);
	}
	const directives: string[] = [];
	for (const work of worksOf(tx.state, participant, "pending")) {
		tx.updateWork(work, { status: "active" });
		if (work.directive !== null) directives.push(work.directive);
	}
	return { posts, directives, integrating };
}

export interface TurnEnd {
	readonly participant: Participant;
	/** The turn's final reply. */
	readonly finalText: string;
	/** Set when the worker's turn ended with a background command still running. */
	readonly waiting?: WaitReason;
	/** The worker copy's content after the turn, for general workers with a copy. */
	readonly copy?: CopyContent;
}

/**
 * Ends a turn. Work the turn finished closes and its final reply goes on the board
 * to each asker, waking them; work still waiting on a background command or on an
 * answer to a question it asked stays open. A report for a turn that is no longer
 * running (it was interrupted by a pause) changes nothing.
 */
export function completeTurn(state: SwarmState, end: TurnEnd, ctx: SwarmContext): SwarmDecision {
	const tx = new SwarmTx(state, ctx);
	const { participant } = end;
	const member = participant === "coordinator" ? undefined : state.members.get(participant);
	const activity = participant === "coordinator" ? state.swarm?.coordinator : member?.activity;
	if (activity?.kind !== "working") return tx.decision();

	if (member?.workingCopy?.kind === "copy" && end.copy !== undefined) recordCopy(tx, member.name, end.copy);
	const waiting = participant === "coordinator" ? undefined : end.waiting;
	const finished = worksOf(state, participant, "active").filter((work) => !waiting && !hasOpenChild(state, work));
	replyToAskers(tx, participant, finished, "done", end.finalText);

	if (participant === "coordinator") tx.updateSwarm({ coordinator: { kind: "idle" } });
	else {
		tx.updateMember(participant, (m) => ({
			...m,
			activity: waiting ? { kind: "waiting", wait: waiting } : { kind: "idle" },
		}));
		wakeQueued(tx);
	}
	if (needsTurn(tx.state, participant)) tx.wake(participant);
	superviseInto(tx);
	return tx.decision();
}

/**
 * A copy's content was measured outside its owner's turn end: a verifier ran something in it, or a
 * landing is about to read it. New content voids every verdict given so far, including one posted
 * in the same turn that changed it.
 */
export function recordCopyContent(
	state: SwarmState,
	input: { readonly member: MemberName; readonly content: CopyContent },
	ctx: SwarmContext,
): SwarmDecision {
	const tx = new SwarmTx(state, ctx);
	const member = state.members.get(input.member);
	const copy = member?.workingCopy;
	if (
		member &&
		copy?.kind === "copy" &&
		copy.version.hash !== input.content.hash &&
		member.activity.kind !== "retired"
	) {
		recordCopy(tx, member.name, input.content);
	}
	return tx.decision();
}

/** The copy reached new content; any verdict a verifier gave on older content no longer counts. */
function recordCopy(tx: SwarmTx, name: MemberName, content: CopyContent): void {
	const sinceSeq = lastSeq(tx.state);
	tx.updateMember(name, (m) =>
		withCopy(m, (copy) =>
			copy.version.hash === content.hash
				? copy
				: { ...copy, version: { hash: content.hash, files: content.files, sinceSeq } },
		),
	);
}

/** Closes `works` and sends one reply post to their askers. Retired askers are skipped. */
export function replyToAskers(
	tx: SwarmTx,
	author: Participant,
	works: readonly Work[],
	outcome: "done" | "failed",
	text: string,
): void {
	if (works.length === 0) return;
	for (const work of works) tx.updateWork(work, { status: outcome });
	const askers: Asker[] = [];
	for (const work of works) {
		const asker = work.asker;
		if (asker === author || askers.includes(asker)) continue;
		if (asker !== "user" && asker !== "coordinator" && tx.state.members.get(asker)?.activity.kind === "retired")
			continue;
		askers.push(asker);
	}
	if (askers.length === 0) return;
	const reply = tx.post({
		source: "auto-reply",
		author,
		to: askers,
		workIds: works.map((work) => work.id),
		outcome,
		text,
	});
	for (const asker of askers) {
		// The user sees the reply as a card in the coordinator's timeline; nothing to deliver.
		if (asker === "user") continue;
		tx.deliver(reply.seq, asker, true);
		tx.wake(asker);
	}
}

/** A slot may have freed up: let queued workers try again, in spawn order. */
export function wakeQueued(tx: SwarmTx): void {
	for (const member of tx.state.members.values()) if (member.activity.kind === "queued") tx.wake(member.name);
}

/**
 * A model request in a worker's turn failed. Each piece of work it handles spends
 * one automatic retry at the revision observed here, so two reports of the same
 * failure spend once. When any budget is used up, the work fails, the failure goes
 * back to the askers as the reply, and the worker is blocked until its next work.
 * Nothing retries while the swarm is paused.
 */
export function failTurn(
	state: SwarmState,
	input: { readonly member: MemberName; readonly message: string },
	ctx: SwarmContext,
): SwarmDecision & { readonly retryAfterMs: number | null } {
	const tx = new SwarmTx(state, ctx);
	const member = state.members.get(input.member);
	if (state.swarm?.phase.kind !== "running" || member?.activity.kind !== "working") {
		return { ...tx.decision(), retryAfterMs: null };
	}
	const works = worksOf(state, input.member, "active");
	const claims = works.map((work) => claimRetry({ revision: work.rev, budget: work.retry }, work.rev, "automatic"));
	if (works.length > 0 && claims.every((claim) => claim.kind === "claimed")) {
		let used = 0;
		let max = 0;
		works.forEach((work, index) => {
			const claim = claims[index];
			const budget = (claim?.kind === "claimed" ? claim.budget : undefined) as RetryBudget;
			tx.updateWork(work, { retry: budget });
			used = Math.max(used, budget.automaticRetries);
			max = Math.max(max, budget.maxAutomaticRetries);
		});
		tx.updateMember(input.member, (m) =>
			m.activity.kind === "working" ? { ...m, activity: { ...m.activity, retry: { used, max } } } : m,
		);
		return { ...tx.decision(), retryAfterMs: automaticRetryDelay(used - 1) };
	}
	replyToAskers(tx, input.member, works, "failed", input.message);
	tx.updateMember(input.member, (m) => ({
		...m,
		activity: { kind: "blocked", reason: { kind: "retry-exhausted", message: input.message } },
	}));
	wakeQueued(tx);
	if (needsTurn(tx.state, input.member)) tx.wake(input.member);
	superviseInto(tx);
	return { ...tx.decision(), retryAfterMs: null };
}

/** The worker's background command ended (or the profile it waited for came free): it picks its work back up. */
export function finishWaiting(state: SwarmState, member: MemberName, ctx: SwarmContext): SwarmDecision {
	const tx = new SwarmTx(state, ctx);
	if (state.members.get(member)?.activity.kind !== "waiting") return tx.decision();
	tx.updateMember(member, (m) => ({ ...m, activity: { kind: "idle" } }));
	if (needsTurn(tx.state, member)) tx.wake(member);
	return tx.decision();
}
