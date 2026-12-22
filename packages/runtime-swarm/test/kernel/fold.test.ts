import { describe, expect, it } from "vitest";
import {
	applySwarmEvent,
	EMPTY_SWARM_STATE,
	foldSwarmEvents,
	type Member,
	type MemberName,
	type Post,
	postSeq,
	type SwarmEvent,
	type SwarmRecord,
	swarmEventId,
	swarmId,
	ZERO_USAGE,
} from "../../src/index.js";

const memberName = (name: string) => name as MemberName;

const first = swarmId("s1");

const swarmRecord = (rev: number, patch: Partial<SwarmRecord> = {}): SwarmEvent => ({
	type: "swarm_state_v1",
	swarmId: patch.id ?? first,
	swarm: {
		id: first,
		rev,
		startedAt: 100,
		phase: { kind: "running" },
		coordinator: { kind: "idle" },
		costPausedAt: null,
		originToolCallId: null,
		goal: null,
		tasks: [],
		...patch,
	},
});

const memberRecord = (rev: number, title: string, id = first): SwarmEvent => {
	const member: Member = {
		name: memberName("api"),
		rev,
		kind: "readonly",
		workingCopy: null,
		colorIndex: 0,
		hiveSlot: 0,
		spawnedAt: 100,
		title,
		model: null,
		session: null,
		activity: { kind: "idle" },
		usage: ZERO_USAGE,
		todoProgress: null,
		todos: [],
		unfinishedTurn: false,
		ranBackgroundCommand: false,
	};
	return { type: "swarm_member_v1", swarmId: id, member };
};

const postRecord = (seq: number, text: string, id = first): SwarmEvent => {
	const post: Post = {
		source: "model",
		seq: postSeq(seq),
		at: 100 + seq,
		author: "coordinator",
		to: [memberName("api")],
		intent: "inform",
		text,
	};
	return { type: "swarm_post_v1", swarmId: id, post };
};

const log: SwarmEvent[] = [
	swarmRecord(1),
	memberRecord(1, "first title"),
	postRecord(1, "one"),
	memberRecord(2, "second title"),
	postRecord(2, "two"),
	swarmRecord(2, { coordinator: { kind: "working", integrating: [] } }),
];

describe("folding swarm records", () => {
	it("rebuilds the latest version of every entity", () => {
		const state = foldSwarmEvents(log);
		expect(state.swarm?.rev).toBe(2);
		expect(state.members.get(memberName("api"))?.title).toBe("second title");
		expect(state.posts.map((post) => post.seq)).toEqual([1, 2]);
	});

	it("gives the same state applied one record at a time as folded at once", () => {
		const incremental = log.reduce(applySwarmEvent, EMPTY_SWARM_STATE);
		expect(incremental).toEqual(foldSwarmEvents(log));
	});

	it("ignores a record it already has, so replaying the log changes nothing", () => {
		const once = foldSwarmEvents(log);
		expect(foldSwarmEvents([...log, ...log])).toEqual(once);
		for (const event of log) expect(applySwarmEvent(once, event)).toBe(once);
	});

	it("never lets an older version of an entity overwrite a newer one", () => {
		const state = foldSwarmEvents([...log, memberRecord(1, "first title"), swarmRecord(1)]);
		expect(state.members.get(memberName("api"))?.title).toBe("second title");
		expect(state.swarm?.coordinator.kind).toBe("working");
	});

	it("keeps posts in seq order and each post once, even when records arrive out of order", () => {
		const state = foldSwarmEvents([
			swarmRecord(1),
			postRecord(3, "c"),
			postRecord(1, "a"),
			postRecord(2, "b"),
			postRecord(1, "dup"),
		]);
		expect(state.posts.map((post) => (post.source === "model" ? post.text : ""))).toEqual(["a", "b", "c"]);
	});

	it("does not change a state it has handed out", () => {
		const before = foldSwarmEvents(log);
		const posts = before.posts;
		applySwarmEvent(before, postRecord(3, "three"));
		expect(before.posts).toBe(posts);
		expect(before.posts).toHaveLength(2);
	});

	it("starts over when a new swarm opens after the last one ended, and ignores the old one's records afterwards", () => {
		const second = swarmId("s2");
		const state = foldSwarmEvents([
			...log,
			swarmRecord(3, { phase: { kind: "ended", at: 200 } }),
			{ ...swarmRecord(1, { id: second, startedAt: 300 }), swarmId: second },
			postRecord(1, "new board", second),
			postRecord(3, "late record of the old swarm"),
			swarmRecord(4, { phase: { kind: "running" } }),
		]);
		expect(state.swarm?.id).toBe(second);
		expect(state.members.size).toBe(0);
		expect(state.posts.map((post) => (post.source === "model" ? post.text : ""))).toEqual(["new board"]);
	});

	it("does not let a different swarm replace one that is still running", () => {
		const state = foldSwarmEvents([
			...log,
			{ ...swarmRecord(1, { id: swarmId("s2"), startedAt: 300 }), swarmId: swarmId("s2") },
		]);
		expect(state.swarm?.id).toBe(first);
	});

	it("names every record version distinctly and the same version identically", () => {
		const ids = log.map(swarmEventId);
		expect(new Set(ids).size).toBe(ids.length);
		expect(swarmEventId(memberRecord(2, "other text"))).toBe(swarmEventId(memberRecord(2, "second title")));
	});
});
