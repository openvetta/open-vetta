import type { Delivery, Landing, Member, Post, SwarmId, SwarmRecord, SwarmState, Work, WorkId } from "./model.js";
import { deliveryKey, EMPTY_SWARM_STATE } from "./model.js";
import type { MemberName } from "./names.js";

/**
 * One persisted record, one-to-one with the `swarm_*_v1` entries of contracts.md.
 * Each carries the whole latest version of one entity, so applying it is an upsert
 * guarded by the entity's revision: replaying, duplicating or reapplying an older
 * record never changes the state.
 */
export type SwarmEvent =
	| { readonly type: "swarm_state_v1"; readonly swarmId: SwarmId; readonly swarm: SwarmRecord }
	| { readonly type: "swarm_member_v1"; readonly swarmId: SwarmId; readonly member: Member }
	| { readonly type: "swarm_post_v1"; readonly swarmId: SwarmId; readonly post: Post }
	| { readonly type: "swarm_work_v1"; readonly swarmId: SwarmId; readonly work: Work }
	| { readonly type: "swarm_delivery_v1"; readonly swarmId: SwarmId; readonly delivery: Delivery }
	| { readonly type: "swarm_landing_v1"; readonly swarmId: SwarmId; readonly landing: Landing };

export type SwarmEventType = SwarmEvent["type"];

/**
 * A stable id per entity version. A rule run twice from the same state yields the
 * same ids, so storage can drop a record whose id it already has.
 */
export function swarmEventId(event: SwarmEvent): string {
	switch (event.type) {
		case "swarm_state_v1":
			return `${event.swarmId}:state:${event.swarm.rev}`;
		case "swarm_member_v1":
			return `${event.swarmId}:member:${event.member.name}:${event.member.rev}`;
		case "swarm_post_v1":
			return `${event.swarmId}:post:${event.post.seq}`;
		case "swarm_work_v1":
			return `${event.swarmId}:work:${event.work.id}:${event.work.rev}`;
		case "swarm_delivery_v1":
			return `${event.swarmId}:delivery:${deliveryKey(event.delivery.seq, event.delivery.recipient)}:${event.delivery.rev}`;
		case "swarm_landing_v1":
			return `${event.swarmId}:landing:${event.landing.id}:${event.landing.rev}`;
	}
}

/** Rebuilds the latest swarm from persisted records in append order. */
export function foldSwarmEvents(events: Iterable<SwarmEvent>, from: SwarmState = EMPTY_SWARM_STATE): SwarmState {
	const draft = new SwarmDraft(from);
	for (const event of events) draft.apply(event);
	return draft.snapshot();
}

/** Applies one record; equal to folding the sequence that ends with it. */
export function applySwarmEvent(state: SwarmState, event: SwarmEvent): SwarmState {
	const draft = new SwarmDraft(state);
	draft.apply(event);
	return draft.snapshot();
}

/**
 * Applies records in place. Each collection is copied at most once, on its first
 * write, so a whole fold or a rule's batch of records costs one copy per touched
 * collection instead of one per record.
 */
export class SwarmDraft {
	private swarm: SwarmRecord | undefined;
	private members: Map<MemberName, Member>;
	private posts: Post[];
	private works: Map<WorkId, Work>;
	private deliveries: Map<string, Delivery>;
	private landings: Map<string, Landing>;
	private readonly owned = new Set<string>();
	private cached: SwarmState | undefined;

	constructor(state: SwarmState) {
		this.swarm = state.swarm;
		this.members = state.members as Map<MemberName, Member>;
		this.posts = state.posts as Post[];
		this.works = state.works as Map<WorkId, Work>;
		this.deliveries = state.deliveries as Map<string, Delivery>;
		this.landings = state.landings as Map<string, Landing>;
		this.cached = state;
	}

	/** A state that later writes never reach. */
	snapshot(): SwarmState {
		const state = this.live();
		this.owned.clear();
		return state;
	}

	/** The current state, valid only until the next write. */
	live(): SwarmState {
		this.cached ??= {
			swarm: this.swarm,
			members: this.members,
			posts: this.posts,
			works: this.works,
			deliveries: this.deliveries,
			landings: this.landings,
		};
		return this.cached;
	}

	apply(event: SwarmEvent): void {
		if (event.type === "swarm_state_v1") {
			this.applySwarm(event.swarm);
			return;
		}
		if (!this.swarm || this.swarm.id !== event.swarmId) return;
		switch (event.type) {
			case "swarm_member_v1": {
				const current = this.members.get(event.member.name);
				if (current && current.rev >= event.member.rev) return;
				this.ownedMembers().set(event.member.name, event.member);
				return;
			}
			case "swarm_post_v1":
				this.applyPost(event.post);
				return;
			case "swarm_work_v1": {
				const current = this.works.get(event.work.id);
				if (current && current.rev >= event.work.rev) return;
				this.ownedWorks().set(event.work.id, event.work);
				return;
			}
			case "swarm_delivery_v1": {
				const key = deliveryKey(event.delivery.seq, event.delivery.recipient);
				const current = this.deliveries.get(key);
				if (current && current.rev >= event.delivery.rev) return;
				this.ownedDeliveries().set(key, event.delivery);
				return;
			}
			case "swarm_landing_v1": {
				const current = this.landings.get(event.landing.id);
				if (current && current.rev >= event.landing.rev) return;
				this.ownedLandings().set(event.landing.id, event.landing);
				return;
			}
		}
	}

	private applySwarm(next: SwarmRecord): void {
		const current = this.swarm;
		if (current && current.id === next.id) {
			if (current.rev >= next.rev) return;
			this.swarm = next;
			this.cached = undefined;
			return;
		}
		// A different swarm replaces the current one only after it ended: one session
		// runs its swarms one after another, and an old record must not bring one back.
		if (current && (current.phase.kind !== "ended" || next.startedAt < current.startedAt)) return;
		this.swarm = next;
		this.members = new Map();
		this.posts = [];
		this.works = new Map();
		this.deliveries = new Map();
		this.landings = new Map();
		this.owned.add("members").add("posts").add("works").add("deliveries").add("landings");
		this.cached = undefined;
	}

	private applyPost(post: Post): void {
		const last = this.posts.at(-1);
		if (!last || last.seq < post.seq) {
			this.ownedPosts().push(post);
			return;
		}
		const index = lowerBound(this.posts, post.seq);
		if (this.posts[index]?.seq === post.seq) return;
		this.ownedPosts().splice(index, 0, post);
	}

	private write(name: string): boolean {
		this.cached = undefined;
		if (this.owned.has(name)) return false;
		this.owned.add(name);
		return true;
	}

	private ownedMembers(): Map<MemberName, Member> {
		if (this.write("members")) this.members = new Map(this.members);
		return this.members;
	}

	private ownedPosts(): Post[] {
		if (this.write("posts")) this.posts = [...this.posts];
		return this.posts;
	}

	private ownedWorks(): Map<WorkId, Work> {
		if (this.write("works")) this.works = new Map(this.works);
		return this.works;
	}

	private ownedDeliveries(): Map<string, Delivery> {
		if (this.write("deliveries")) this.deliveries = new Map(this.deliveries);
		return this.deliveries;
	}

	private ownedLandings(): Map<string, Landing> {
		if (this.write("landings")) this.landings = new Map(this.landings);
		return this.landings;
	}
}

/** Index of the first post whose seq is not below `seq`. */
export function lowerBound(posts: readonly Post[], seq: number): number {
	let low = 0;
	let high = posts.length;
	while (low < high) {
		const mid = (low + high) >>> 1;
		if ((posts[mid] as Post).seq < seq) low = mid + 1;
		else high = mid;
	}
	return low;
}
