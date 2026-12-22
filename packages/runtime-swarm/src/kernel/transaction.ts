import { DEFAULT_AUTOMATIC_RETRIES } from "../retry-budget.js";
import { SwarmDraft, type SwarmEvent } from "./events.js";
import type {
	Delivery,
	Landing,
	Member,
	Post,
	PostSeq,
	SwarmContext,
	SwarmId,
	SwarmRecord,
	SwarmState,
	SwarmWorkspace,
	Work,
	WorkId,
} from "./model.js";
import { deliveryKey, postSeq, workId } from "./model.js";
import type { Asker, MemberName, Participant } from "./names.js";
import { lastSeq, memberOrThrow } from "./queries.js";

/**
 * What a rule decided. Persist `events` in order before acting on `wake` or
 * `interrupt`; `state` is the state with `events` applied.
 */
export interface SwarmDecision {
	readonly state: SwarmState;
	readonly events: readonly SwarmEvent[];
	/** Participants to start a turn for, through `beginTurn`. */
	readonly wake: readonly Participant[];
	/** Participants whose running turn and process tree must stop now. */
	readonly interrupt: readonly Participant[];
}

export type SwarmResult<TOk extends object, TError> =
	| ({ readonly ok: true } & SwarmDecision & TOk)
	| { readonly ok: false; readonly error: TError };

type WithoutSeq<T> = T extends unknown ? Omit<T, "seq" | "at"> : never;

/** Collects the records one rule writes, applying each so later steps see it. */
export class SwarmTx {
	private readonly draft: SwarmDraft;
	private readonly events: SwarmEvent[] = [];
	private readonly wakeSet = new Set<Participant>();
	private readonly interruptSet = new Set<Participant>();
	private nextWorkId: number | undefined;

	constructor(
		state: SwarmState,
		readonly ctx: SwarmContext,
	) {
		this.draft = new SwarmDraft(state);
	}

	get state(): SwarmState {
		return this.draft.live();
	}

	get swarm(): SwarmRecord {
		const swarm = this.state.swarm;
		if (!swarm) throw new Error("No swarm");
		return swarm;
	}

	private get swarmId(): SwarmId {
		return this.swarm.id;
	}

	private emit(event: SwarmEvent): void {
		this.draft.apply(event);
		this.events.push(event);
	}

	openSwarm(id: SwarmId, originToolCallId: string | null, goal: string | null, workspace: SwarmWorkspace): void {
		const swarm: SwarmRecord = {
			id,
			rev: 1,
			startedAt: this.ctx.now,
			phase: { kind: "running" },
			coordinator: { kind: "working", integrating: [] },
			originToolCallId,
			workspace,
			goal,
			tasks: [],
		};
		this.emit({ type: "swarm_state_v1", swarmId: id, swarm });
		this.nextWorkId = undefined;
	}

	updateSwarm(patch: Partial<Omit<SwarmRecord, "id" | "rev" | "startedAt">>): void {
		const swarm = { ...this.swarm, ...patch, rev: this.swarm.rev + 1 };
		this.emit({ type: "swarm_state_v1", swarmId: swarm.id, swarm });
	}

	addMember(member: Member): void {
		this.emit({ type: "swarm_member_v1", swarmId: this.swarmId, member });
	}

	updateMember(name: MemberName, update: (member: Member) => Member): Member {
		const current = memberOrThrow(this.state, name);
		const member = { ...update(current), rev: current.rev + 1 };
		this.emit({ type: "swarm_member_v1", swarmId: this.swarmId, member });
		return member;
	}

	post(input: WithoutSeq<Post>): Post {
		const post = { ...input, seq: postSeq(lastSeq(this.state) + 1), at: this.ctx.now } as Post;
		this.emit({ type: "swarm_post_v1", swarmId: this.swarmId, post });
		return post;
	}

	deliver(seq: PostSeq, recipient: Participant, wakes: boolean): void {
		const delivery: Delivery = { seq, recipient, rev: 1, status: "pending", wakes };
		this.emit({ type: "swarm_delivery_v1", swarmId: this.swarmId, delivery });
	}

	settleDelivery(current: Delivery, status: "delivered" | "void"): void {
		if (this.state.deliveries.get(deliveryKey(current.seq, current.recipient))?.status !== "pending") return;
		const delivery = { ...current, status, rev: current.rev + 1 };
		this.emit({ type: "swarm_delivery_v1", swarmId: this.swarmId, delivery });
	}

	addWork(input: {
		assignee: Participant;
		asker: Asker;
		triggerSeq: PostSeq;
		parents?: readonly WorkId[];
		directive?: string;
		status?: "pending" | "active";
	}): Work {
		if (this.nextWorkId === undefined) {
			let max = 0;
			for (const id of this.state.works.keys()) max = Math.max(max, id);
			this.nextWorkId = max + 1;
		}
		const work: Work = {
			id: workId(this.nextWorkId++),
			rev: 1,
			assignee: input.assignee,
			asker: input.asker,
			triggerSeq: input.triggerSeq,
			parents: input.parents ?? [],
			directive: input.directive ?? null,
			retry: { maxAutomaticRetries: DEFAULT_AUTOMATIC_RETRIES, automaticRetries: 0 },
			status: input.status ?? "pending",
		};
		this.emit({ type: "swarm_work_v1", swarmId: this.swarmId, work });
		return work;
	}

	updateWork(current: Work, patch: Partial<Omit<Work, "id" | "rev">>): Work {
		const work = { ...current, ...patch, rev: current.rev + 1 };
		this.emit({ type: "swarm_work_v1", swarmId: this.swarmId, work });
		return work;
	}

	putLanding(landing: Landing): void {
		this.emit({ type: "swarm_landing_v1", swarmId: this.swarmId, landing });
	}

	wake(participant: Participant): void {
		this.wakeSet.add(participant);
	}

	interrupt(participant: Participant): void {
		this.interruptSet.add(participant);
	}

	/** Wakes only what can start now: a running swarm, and a participant that is not already running or retired. */
	decision(): SwarmDecision {
		const state = this.draft.snapshot();
		const running = state.swarm?.phase.kind === "running";
		const wake = [...this.wakeSet].filter((participant) => {
			if (!running) return false;
			if (participant === "coordinator") return state.swarm?.coordinator.kind === "idle";
			const activity = state.members.get(participant)?.activity.kind;
			return activity !== undefined && activity !== "working" && activity !== "retired";
		});
		return { state, events: this.events, wake, interrupt: [...this.interruptSet] };
	}
}
