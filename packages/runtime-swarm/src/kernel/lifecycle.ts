import type { CopyContent, Member, PauseReason, SwarmContext, SwarmState } from "./model.js";
import { withCopy } from "./model.js";
import type { MemberName, Participant } from "./names.js";
import {
	awaitsLanding,
	hasUnlandedChanges,
	isOpenWork,
	isVerdictOutdated,
	isVerified,
	liveMembers,
	membersAwaitingLanding,
	needsTurn,
} from "./queries.js";
import { type SwarmDecision, type SwarmResult, SwarmTx } from "./transaction.js";
import { replyToAskers, wakeQueued } from "./turns.js";

/** A swarm exists and has workers that have not retired: the session is a coordinator and stays read-only. */
export function isCoordinatorReadOnly(state: SwarmState): boolean {
	return liveMembers(state).length > 0;
}

// ---------------------------------------------------------------------------
// Pause and resume

/**
 * Stop, restart and the spend line all pause the same way: every running worker
 * (and the coordinator) is interrupted and its process tree ended, workers go to
 * standby with their turn marked unfinished, and nothing retires, nothing is
 * discarded, nothing is delivered or retried until the swarm resumes.
 */
export function pauseSwarm(state: SwarmState, reason: PauseReason, ctx: SwarmContext): SwarmDecision {
	const tx = new SwarmTx(state, ctx);
	pauseInto(tx, reason);
	return tx.decision();
}

export function pauseInto(tx: SwarmTx, reason: PauseReason): void {
	if (tx.state.swarm?.phase.kind !== "running") return;
	tx.updateSwarm({ phase: { kind: "paused", reason, at: tx.ctx.now } });
	standDown(tx);
}

/** Interrupts everything running and puts every live worker on standby. */
function standDown(tx: SwarmTx, coordinator: "interrupt" | "leave-running" = "interrupt"): void {
	if (coordinator === "interrupt" && tx.swarm.coordinator.kind === "working") {
		tx.interrupt("coordinator");
		tx.updateSwarm({ coordinator: { kind: "idle" } });
	}
	for (const member of liveMembers(tx.state)) {
		const kind = member.activity.kind;
		if (kind === "idle" || kind === "blocked") continue;
		const cutShort = kind === "working" || kind === "waiting";
		if (cutShort) tx.interrupt(member.name);
		tx.updateMember(member.name, (m) => ({
			...m,
			activity: { kind: "idle" },
			unfinishedTurn: m.unfinishedTurn || cutShort,
		}));
	}
}

/**
 * After an app restart nothing is running any more. A running swarm pauses instead
 * of quietly spending the user's money; each worker that was mid-turn is marked
 * unfinished, its copy untouched and its queued posts kept. Running it twice is
 * the same as running it once.
 */
export function recoverAfterRestart(state: SwarmState, ctx: SwarmContext): SwarmDecision {
	const tx = new SwarmTx(state, ctx);
	const phase = state.swarm?.phase.kind;
	if (phase === undefined || phase === "ended") return tx.decision();
	if (phase === "running") tx.updateSwarm({ phase: { kind: "paused", reason: "app-restart", at: ctx.now } });
	standDown(tx);
	// The processes are already gone.
	return { ...tx.decision(), interrupt: [] };
}

export type ResumeMode =
	/** The user pressed Continue on the restart stage: pick every unfinished turn back up. */
	| "continue"
	/**
	 * The user sent the coordinator a new message: it decides what happens next, so
	 * every post, reply and piece of work left over from before the pause is voided
	 * (ADR-0125, rule 6). The board keeps them all for `board_read`.
	 */
	| "redirect";

export function resumeSwarm(state: SwarmState, mode: ResumeMode, ctx: SwarmContext): SwarmDecision {
	const tx = new SwarmTx(state, ctx);
	if (state.swarm?.phase.kind !== "paused") return tx.decision();
	tx.updateSwarm({ phase: { kind: "running" } });
	if (mode === "redirect") {
		for (const delivery of state.deliveries.values()) {
			if (delivery.status === "pending") tx.settleDelivery(delivery, "void");
		}
		for (const work of state.works.values()) if (isOpenWork(work)) tx.updateWork(work, { status: "void" });
		return tx.decision();
	}
	if (needsTurn(tx.state, "coordinator")) tx.wake("coordinator");
	for (const member of liveMembers(tx.state)) if (needsTurn(tx.state, member.name)) tx.wake(member.name);
	return tx.decision();
}

// ---------------------------------------------------------------------------
// Landing

export type LandingError =
	| { readonly kind: "not-coordinator" }
	| { readonly kind: "unknown-member"; readonly name: string }
	| { readonly kind: "retired-member"; readonly name: string }
	/** Read-only workers, verifiers and workers under write claims have nothing to land. */
	| { readonly kind: "no-working-copy"; readonly name: string }
	/** Landing reads a copy the worker might still be writing; it waits until the worker stands by. */
	| { readonly kind: "worker-busy"; readonly name: string };

/** Checks a landing before the host runs it; only the coordinator lands anything. */
export function prepareLanding(
	state: SwarmState,
	input: { readonly requestedBy: Participant; readonly member: MemberName },
): { readonly ok: true; readonly copyId: string } | { readonly ok: false; readonly error: LandingError } {
	if (input.requestedBy !== "coordinator") return { ok: false, error: { kind: "not-coordinator" } };
	const member = state.members.get(input.member);
	if (!member) return { ok: false, error: { kind: "unknown-member", name: input.member } };
	// A retired worker lands only changes the user restored from a discard.
	if (member.activity.kind === "retired" && !awaitsLanding(state, member)) {
		return { ok: false, error: { kind: "retired-member", name: member.name } };
	}
	if (member.workingCopy?.kind !== "copy") return { ok: false, error: { kind: "no-working-copy", name: member.name } };
	if (member.activity.kind === "working" || member.activity.kind === "queued") {
		return { ok: false, error: { kind: "worker-busy", name: member.name } };
	}
	return { ok: true, copyId: member.workingCopy.id };
}

/** What the working copy service reported for a landing (ADR-0181), plus the copy's hash afterwards. */
export type LandingOutcome =
	| {
			readonly status: "landed";
			readonly files: readonly string[];
			/** Null when nothing changed. */
			readonly landingId: string | null;
			/** The copy's content hash after the landing: its new state with nothing to land. */
			readonly copyHash: string;
	  }
	/** The sync left conflicts in the copy; nothing reached the coordinator's directory. */
	| { readonly status: "conflicted"; readonly files: readonly string[] }
	/** The user touched the same files meanwhile; nothing was written. Try again. */
	| { readonly status: "retry"; readonly files: readonly string[] };

/**
 * Records a landing. A landing is marked verified when a verifier spoke about the
 * copy's current content. A conflict never reaches the coordinator's directory: it
 * stays in the copy, the worker is asked to resolve it, and nothing is recorded as
 * landed.
 */
export function recordLandingOutcome(
	state: SwarmState,
	input: { readonly member: MemberName; readonly outcome: LandingOutcome },
	ctx: SwarmContext,
): SwarmDecision {
	const tx = new SwarmTx(state, ctx);
	const member = state.members.get(input.member);
	const copy = member?.workingCopy;
	if (!member || copy?.kind !== "copy") return tx.decision();
	const { outcome } = input;
	if (outcome.status === "retry") return tx.decision();

	if (outcome.status === "conflicted" && member.activity.kind === "retired") {
		// Nobody is left to resolve it: the conflict stays in the copy and the coordinator is told.
		const notice = tx.post({
			source: "system",
			to: ["coordinator"],
			notice: { kind: "sync-conflict", member: member.name, files: outcome.files },
		});
		tx.deliver(notice.seq, "coordinator", false);
		return tx.decision();
	}

	if (outcome.status === "conflicted") {
		const notice = tx.post({
			source: "system",
			to: [member.name],
			notice: { kind: "sync-conflict", member: member.name, files: outcome.files },
		});
		tx.deliver(notice.seq, member.name, true);
		tx.addWork({ assignee: member.name, asker: "coordinator", triggerSeq: notice.seq });
		tx.updateMember(member.name, (m) =>
			m.activity.kind === "retired"
				? m
				: { ...m, activity: { kind: "blocked", reason: { kind: "sync-conflict", files: outcome.files } } },
		);
		tx.wake(member.name);
		return tx.decision();
	}

	if (outcome.landingId !== null) {
		const verified = isVerified(state, member);
		const verdictOutdated = isVerdictOutdated(state, member);
		tx.putLanding({
			kind: "landed",
			id: outcome.landingId,
			rev: 1,
			member: member.name,
			files: outcome.files,
			verified,
			verdictOutdated,
			at: ctx.now,
			status: "applied",
		});
		const notice = tx.post({
			source: "system",
			to: ["coordinator"],
			notice: {
				kind: "landed",
				member: member.name,
				landingId: outcome.landingId,
				files: outcome.files,
				verified,
				verdictOutdated,
			},
		});
		tx.deliver(notice.seq, "coordinator", false);
	}
	tx.updateMember(member.name, (m) =>
		withCopy(m, (copy) => ({
			...copy,
			version: { ...copy.version, hash: outcome.copyHash, files: 0 },
			cleanHash: outcome.copyHash,
		})),
	);
	return tx.decision();
}

/**
 * The user undid a landing: the worker's changes are waiting to land again. `copy` is the copy
 * measured after the undo; its content did not change, so verdicts on it still count.
 */
export function recordLandingUndone(
	state: SwarmState,
	landingId: string,
	ctx: SwarmContext,
	copy?: CopyContent,
): SwarmDecision {
	const tx = new SwarmTx(state, ctx);
	const landing = state.landings.get(landingId);
	if (landing?.kind !== "landed" || landing.status !== "applied") return tx.decision();
	tx.putLanding({ ...landing, status: "undone", rev: landing.rev + 1 });
	if (state.members.has(landing.member)) {
		tx.updateMember(landing.member, (m) =>
			withCopy(m, (current) => ({
				...current,
				version: {
					...current.version,
					hash: copy?.hash ?? current.version.hash,
					files: copy?.files ?? Math.max(current.version.files, landing.files.length),
				},
				cleanHash: null,
			})),
		);
	}
	return tx.decision();
}

/** The user brought discarded changes back from their snapshot. */
export function recordDiscardRestored(state: SwarmState, landingId: string, ctx: SwarmContext): SwarmDecision {
	const tx = new SwarmTx(state, ctx);
	const landing = state.landings.get(landingId);
	if (landing?.kind !== "discarded" || landing.status !== "discarded") return tx.decision();
	tx.putLanding({ ...landing, status: "restored", rev: landing.rev + 1 });
	// The worker stays retired. Its copy is back and waits to land: the coordinator lands it and
	// the end of the swarm lists it, like a live worker's.
	const notice = tx.post({
		source: "system",
		to: ["coordinator"],
		notice: { kind: "restored", member: landing.member, landingId },
	});
	tx.deliver(notice.seq, "coordinator", false);
	return tx.decision();
}

// ---------------------------------------------------------------------------
// Removal and retirement

export type RemovalError =
	| { readonly kind: "not-coordinator" }
	| { readonly kind: "unknown-member"; readonly name: string }
	| { readonly kind: "retired-member"; readonly name: string }
	/** The copy holds unlanded changes: the caller must say whether to land or discard them. */
	| { readonly kind: "changes-need-decision"; readonly name: string };

export type RemovalPlan = SwarmResult<
	{
		/** What the host does with the copy before calling `retireWorker`. */
		readonly copyAction: "land" | "discard" | "none";
	},
	RemovalError
>;

/**
 * First half of removing a worker: checks the request, interrupts the worker if it
 * is running, and says what must happen to its copy. The host then lands
 * (`recordLandingOutcome`) or discards, and calls `retireWorker`.
 */
export function prepareRemoval(
	state: SwarmState,
	input: { readonly requestedBy: Participant; readonly member: MemberName; readonly changes?: "land" | "discard" },
	ctx: SwarmContext,
): RemovalPlan {
	if (input.requestedBy !== "coordinator") return { ok: false, error: { kind: "not-coordinator" } };
	const member = state.members.get(input.member);
	if (!member) return { ok: false, error: { kind: "unknown-member", name: input.member } };
	if (member.activity.kind === "retired") return { ok: false, error: { kind: "retired-member", name: member.name } };
	const unlanded = hasUnlandedChanges(member);
	if (unlanded && !input.changes) return { ok: false, error: { kind: "changes-need-decision", name: member.name } };

	const tx = new SwarmTx(state, ctx);
	const kind = member.activity.kind;
	if (kind === "working" || kind === "waiting" || kind === "queued") {
		if (kind !== "queued") tx.interrupt(member.name);
		tx.updateMember(member.name, (m) => ({ ...m, activity: { kind: "idle" }, unfinishedTurn: kind !== "queued" }));
		wakeQueued(tx);
	}
	return { ok: true, ...tx.decision(), copyAction: unlanded ? (input.changes ?? "none") : "none" };
}

export type RetireDisposition =
	/** Nothing is waiting to land: no copy, write claims, or every change already landed. */
	| { readonly kind: "clean" }
	/** The copy was snapshotted, then removed. `snapshotRef` restores it. */
	| { readonly kind: "discarded"; readonly landingId: string; readonly snapshotRef: string };

export type RetireError =
	| { readonly kind: "unknown-member"; readonly name: string }
	/** Retiring would lose changes that neither landed nor were snapshotted. */
	| { readonly kind: "unlanded-changes"; readonly name: string }
	| { readonly kind: "no-snapshot" };

/**
 * Retires a worker for good. Its copy's changes must have landed, or have been
 * discarded with a snapshot that the landing record can restore. Open work it was
 * handling for other workers fails back to them; work the coordinator gave it is
 * dropped, since the coordinator is the one removing it. When the last worker
 * retires, the swarm ends.
 */
export function retireWorker(
	state: SwarmState,
	input: { readonly member: MemberName; readonly disposition: RetireDisposition },
	ctx: SwarmContext,
): SwarmResult<{ readonly swarmEnded: boolean }, RetireError> {
	const member = state.members.get(input.member);
	if (!member) return { ok: false, error: { kind: "unknown-member", name: input.member } };
	const tx = new SwarmTx(state, ctx);
	const { disposition } = input;
	const restored = member.activity.kind === "retired" && awaitsLanding(state, member);
	if (member.activity.kind === "retired" && !restored) {
		// The last restored changes landed while the swarm was ending: nothing is left to wait for.
		const done =
			tx.swarm.phase.kind === "ending" &&
			liveMembers(state).length === 0 &&
			membersAwaitingLanding(state).length === 0;
		if (done) endNow(tx);
		return { ok: true, ...tx.decision(), swarmEnded: done };
	}
	if (disposition.kind === "clean" && hasUnlandedChanges(member)) {
		return { ok: false, error: { kind: "unlanded-changes", name: member.name } };
	}
	if (disposition.kind === "discarded" && (member.workingCopy?.kind !== "copy" || !disposition.snapshotRef)) {
		return { ok: false, error: { kind: "no-snapshot" } };
	}
	if (restored) discardRestored(tx, member, disposition);
	else retire(tx, member, disposition);
	// Restored changes that still wait to land keep the swarm open: the coordinator lands them or the user decides.
	const swarmEnded = liveMembers(tx.state).length === 0 && membersAwaitingLanding(tx.state).length === 0;
	if (swarmEnded) endNow(tx);
	return { ok: true, ...tx.decision(), swarmEnded };
}

/**
 * A retired worker's restored changes were landed or discarded again. Landing needs no record
 * here (`recordLandingOutcome` wrote it); discarding turns the restored record back into a
 * discarded one, so the changes can be restored once more.
 */
function discardRestored(tx: SwarmTx, member: Member, disposition: RetireDisposition): void {
	if (disposition.kind !== "discarded") return;
	for (const landing of tx.state.landings.values()) {
		if (landing.kind === "discarded" && landing.member === member.name && landing.status === "restored") {
			tx.putLanding({ ...landing, status: "discarded", rev: landing.rev + 1, snapshotRef: disposition.snapshotRef });
		}
	}
}

function retire(tx: SwarmTx, member: Member, disposition: RetireDisposition): void {
	const ending = tx.swarm.phase.kind === "ending";
	if (member.activity.kind === "working" || member.activity.kind === "waiting") tx.interrupt(member.name);
	for (const delivery of tx.state.deliveries.values()) {
		if (delivery.recipient === member.name && delivery.status === "pending") tx.settleDelivery(delivery, "void");
	}
	const open = [...tx.state.works.values()].filter((work) => work.assignee === member.name && isOpenWork(work));
	const owedToOthers = ending ? [] : open.filter((work) => work.asker !== "coordinator");
	for (const work of open) if (!owedToOthers.includes(work)) tx.updateWork(work, { status: "void" });
	replyToAskers(tx, member.name, owedToOthers, "failed", `@${member.name} was removed from the swarm.`);

	if (disposition.kind === "discarded") {
		tx.putLanding({
			kind: "discarded",
			id: disposition.landingId,
			rev: 1,
			member: member.name,
			snapshotRef: disposition.snapshotRef,
			at: tx.ctx.now,
			status: "discarded",
		});
		const notice = tx.post({
			source: "system",
			to: ["coordinator"],
			notice: { kind: "discarded", member: member.name, landingId: disposition.landingId },
		});
		tx.deliver(notice.seq, "coordinator", false);
	}
	tx.updateMember(member.name, (m) => {
		const retired = { ...m, activity: { kind: "retired", at: tx.ctx.now } } as const;
		// Write claims are released on retirement.
		return retired.kind === "general" && retired.workingCopy.kind === "claims"
			? { ...retired, workingCopy: { ...retired.workingCopy, paths: [] } }
			: retired;
	});
	if (!ending) {
		const notice = tx.post({
			source: "system",
			to: ["coordinator"],
			notice: { kind: "retired", member: member.name },
		});
		tx.deliver(notice.seq, "coordinator", false);
	}
}

function endNow(tx: SwarmTx): void {
	for (const delivery of tx.state.deliveries.values()) {
		if (delivery.status === "pending") tx.settleDelivery(delivery, "void");
	}
	for (const work of tx.state.works.values()) if (isOpenWork(work)) tx.updateWork(work, { status: "void" });
	tx.updateSwarm({ phase: { kind: "ended", at: tx.ctx.now }, coordinator: { kind: "idle" } });
}

// ---------------------------------------------------------------------------
// Ending

export type EndError = { readonly kind: "no-swarm" };

export type EndResult = SwarmResult<
	| { readonly outcome: "ended" }
	/** Unlanded changes remain: the user chooses on the end stage, then each worker retires through `retireWorker`. */
	| { readonly outcome: "needs-user-choice"; readonly unlanded: readonly MemberName[] },
	EndError
>;

/**
 * Ends the swarm, from `swarm_end` or the panel's End button. Every running
 * worker stops; the coordinator's turn does not. Workers with nothing to land retire now; if any copy still holds unlanded
 * changes the swarm waits in `ending` for the user's choice.
 */
export function endSwarm(state: SwarmState, ctx: SwarmContext): EndResult {
	const phase = state.swarm?.phase.kind;
	if (phase === undefined || phase === "ended") return { ok: false, error: { kind: "no-swarm" } };
	const tx = new SwarmTx(state, ctx);
	if (phase !== "ending") tx.updateSwarm({ phase: { kind: "ending", at: ctx.now } });
	// `swarm_end` runs inside the coordinator's own turn; only the workers stop.
	standDown(tx, "leave-running");
	const unlanded: MemberName[] = [];
	for (const member of liveMembers(tx.state)) {
		if (hasUnlandedChanges(member)) unlanded.push(member.name);
		else retire(tx, member, { kind: "clean" });
	}
	// Restored changes of workers that retired earlier wait for the same choice.
	for (const member of membersAwaitingLanding(tx.state)) {
		if (member.activity.kind === "retired") unlanded.push(member.name);
	}
	if (unlanded.length === 0) {
		endNow(tx);
		return { ok: true, ...tx.decision(), outcome: "ended" };
	}
	return { ok: true, ...tx.decision(), outcome: "needs-user-choice", unlanded };
}
