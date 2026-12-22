import { lowerBound } from "./events.js";
import type { Delivery, Member, Post, PostSeq, SwarmState, SwarmUsage, Work } from "./model.js";
import { ZERO_USAGE } from "./model.js";
import type { MemberName, Participant } from "./names.js";

export const isOpenWork = (work: Work) => work.status === "pending" || work.status === "active";

export function worksOf(state: SwarmState, assignee: Participant, status?: Work["status"]): Work[] {
	const result: Work[] = [];
	for (const work of state.works.values()) {
		if (work.assignee === assignee && (status ? work.status === status : isOpenWork(work))) result.push(work);
	}
	return result;
}

/** Open work that asked something on behalf of `work`; the asker keeps `work` open until it closes. */
export function hasOpenChild(state: SwarmState, work: Work): boolean {
	for (const other of state.works.values()) if (isOpenWork(other) && other.parents.includes(work.id)) return true;
	return false;
}

export function pendingDeliveries(state: SwarmState, recipient: Participant): Delivery[] {
	const result: Delivery[] = [];
	for (const delivery of state.deliveries.values()) {
		if (delivery.recipient === recipient && delivery.status === "pending") result.push(delivery);
	}
	return result.sort((a, b) => a.seq - b.seq);
}

/**
 * Whether a participant on standby has something a turn would do: new work, a post
 * that wakes it, or open work nothing else is holding (an interrupted turn, or a
 * background command that finished).
 */
export function needsTurn(state: SwarmState, participant: Participant): boolean {
	if (pendingDeliveries(state, participant).some((delivery) => delivery.wakes)) return true;
	const member = participant === "coordinator" ? undefined : state.members.get(participant);
	if (member?.activity.kind === "waiting") return worksOf(state, participant, "pending").length > 0;
	return worksOf(state, participant).some((work) => work.status === "pending" || !hasOpenChild(state, work));
}

export function findPost(state: SwarmState, seq: PostSeq): Post | undefined {
	const post = state.posts[lowerBound(state.posts, seq)];
	return post?.seq === seq ? post : undefined;
}

export const lastSeq = (state: SwarmState): PostSeq | 0 => state.posts.at(-1)?.seq ?? 0;

export const liveMembers = (state: SwarmState): Member[] =>
	[...state.members.values()].filter((member) => member.activity.kind !== "retired");

export const workingWorkerCount = (state: SwarmState): number =>
	[...state.members.values()].filter((member) => member.activity.kind === "working").length;

/** A general worker whose copy holds changes that have not landed. Claims write in place, so never. */
export function hasUnlandedChanges(member: Member): boolean {
	return member.workingCopy?.kind === "copy" && member.workingCopy.version.hash !== member.workingCopy.cleanHash;
}

/**
 * Workers that retired with their changes discarded and whose changes the user then restored. A
 * restored copy waits to land like a live worker's, but the worker itself stays retired.
 */
export function restoredMembers(state: SwarmState): ReadonlySet<MemberName> {
	const names = new Set<MemberName>();
	for (const landing of state.landings.values()) {
		if (landing.kind === "discarded" && landing.status === "restored") names.add(landing.member);
	}
	return names;
}

/** The copy holds changes that wait to land: a live worker's, or a restored retired worker's. */
export function awaitsLanding(state: SwarmState, member: Member): boolean {
	if (!hasUnlandedChanges(member)) return false;
	return member.activity.kind !== "retired" || restoredMembers(state).has(member.name);
}

/** Every worker whose copy waits to land, in spawn order. */
export function membersAwaitingLanding(state: SwarmState): Member[] {
	const restored = restoredMembers(state);
	return [...state.members.values()].filter(
		(member) => hasUnlandedChanges(member) && (member.activity.kind !== "retired" || restored.has(member.name)),
	);
}

/** How many files a worker's copy would land; at least 1 whenever it has unlanded changes. */
export function unlandedFileCount(member: Member): number {
	if (!hasUnlandedChanges(member) || member.workingCopy?.kind !== "copy") return 0;
	return Math.max(1, member.workingCopy.version.files);
}

/** Some worker started a background command, so the swarm's spend may leave out an external agent's. */
export const mayExcludeExternalCost = (state: SwarmState): boolean =>
	[...state.members.values()].some((member) => member.ranBackgroundCommand);

/** A verifier posted to the worker or named `@worker` in a post. */
function isVerdictOn(state: SwarmState, member: Member, post: Post): boolean {
	if (post.source !== "model" && post.source !== "auto-reply") return false;
	if (post.author === "coordinator" || state.members.get(post.author)?.kind !== "verifier") return false;
	return (post.to as readonly string[]).includes(member.name) || post.text.includes(`@${member.name}`);
}

/** A verifier spoke about this worker's current copy, after it reached its current content. */
export function isVerified(state: SwarmState, member: Member): boolean {
	const copy = member.workingCopy;
	if (copy?.kind !== "copy") return false;
	return state.posts.some((post) => post.seq > copy.version.sinceSeq && isVerdictOn(state, member, post));
}

/**
 * A verifier spoke about these changes, but the copy changed afterwards. Verdicts before the worker's
 * last landing were about changes that are already in, so they do not count.
 */
export function isVerdictOutdated(state: SwarmState, member: Member): boolean {
	if (member.workingCopy?.kind !== "copy" || isVerified(state, member)) return false;
	for (let index = state.posts.length - 1; index >= 0; index -= 1) {
		const post = state.posts[index] as Post;
		if (post.source === "system" && post.notice.kind === "landed" && post.notice.member === member.name) return false;
		if (isVerdictOn(state, member, post)) return true;
	}
	return false;
}

export function addUsage(a: SwarmUsage, b: SwarmUsage): SwarmUsage {
	return {
		input: a.input + b.input,
		output: a.output + b.output,
		cacheRead: a.cacheRead + b.cacheRead,
		cacheWrite: a.cacheWrite + b.cacheWrite,
		costTotal: a.costTotal + b.costTotal,
	};
}

/** Every worker's usage, retired ones included. The coordinator's own turns are the session's. */
export const swarmUsage = (state: SwarmState): SwarmUsage =>
	[...state.members.values()].reduce((total, member) => addUsage(total, member.usage), ZERO_USAGE);

export const memberOrThrow = (state: SwarmState, name: MemberName): Member => {
	const member = state.members.get(name);
	if (!member) throw new Error(`Unknown swarm member ${name}`);
	return member;
};
