import { lowerBound } from "./events.js";
import type {
	BlockReason,
	Member,
	Post,
	PostSeq,
	SwarmPhase,
	SwarmState,
	SwarmTask,
	SwarmUsage,
	SystemNotice,
	WaitReason,
	WorkerKind,
} from "./model.js";
import { BOARD_READ_DEFAULT_LIMIT, BOARD_READ_MAX_LIMIT, COORDINATOR_CLIP_CHARS } from "./model.js";
import type { MemberName, Participant } from "./names.js";
import { hasUnlandedChanges, isVerified, liveMembers, membersAwaitingLanding, swarmUsage } from "./queries.js";

// ---------------------------------------------------------------------------
// User-visible state (ui.md「状态」)

/** The six worker states the UI shows, plus the swarm-wide pause. */
export type VisibleState =
	| { readonly kind: "working"; readonly retry: { readonly used: number; readonly max: number } | null }
	| { readonly kind: "waiting"; readonly wait: WaitReason }
	| { readonly kind: "idle" }
	| { readonly kind: "queued" }
	| { readonly kind: "blocked"; readonly reason: BlockReason }
	| { readonly kind: "retired" }
	/** The whole swarm is paused; `unfinishedTurn` says this worker was cut short. */
	| { readonly kind: "paused"; readonly unfinishedTurn: boolean };

export function userVisibleState(member: Member, phase: SwarmPhase): VisibleState {
	const activity = member.activity;
	if (activity.kind === "retired") return { kind: "retired" };
	if (phase.kind === "paused") return { kind: "paused", unfinishedTurn: member.unfinishedTurn };
	switch (activity.kind) {
		case "working":
			return { kind: "working", retry: activity.retry };
		case "waiting":
			return { kind: "waiting", wait: activity.wait };
		case "blocked":
			return { kind: "blocked", reason: activity.reason };
		case "queued":
			return { kind: "queued" };
		case "idle":
			return { kind: "idle" };
	}
}

/** Some worker is in a turn, waiting inside one, or queued for one; false while paused or ended. */
export function hasWorkInProgress(state: SwarmState): boolean {
	if (state.swarm?.phase.kind !== "running") return false;
	return [...state.members.values()].some(({ activity }) => ["working", "waiting", "queued"].includes(activity.kind));
}

// ---------------------------------------------------------------------------
// Roster and summary

export interface RosterLine {
	readonly name: MemberName;
	readonly kind: WorkerKind;
	readonly title: string | null;
	readonly colorIndex: number;
	readonly hiveSlot: number;
	readonly state: VisibleState;
	readonly unlandedChanges: boolean;
	/** A verifier spoke about the copy's current content. */
	readonly verified: boolean;
	readonly todoProgress: Member["todoProgress"];
	readonly costTotal: number;
}

/** Every worker that has not retired, in spawn order. */
export function rosterLines(state: SwarmState): RosterLine[] {
	const phase = state.swarm?.phase;
	if (!phase) return [];
	return liveMembers(state).map((member) => ({
		name: member.name,
		kind: member.kind,
		title: member.title,
		colorIndex: member.colorIndex,
		hiveSlot: member.hiveSlot,
		state: userVisibleState(member, phase),
		unlandedChanges: hasUnlandedChanges(member),
		verified: isVerified(state, member),
		todoProgress: member.todoProgress,
		costTotal: member.usage.costTotal,
	}));
}

export interface SwarmSummary {
	readonly phase: SwarmPhase["kind"] | "none";
	/** Workers that have not retired. */
	readonly workers: number;
	readonly busy: number;
	readonly blocked: number;
	readonly unlandedChanges: number;
	/** Every worker's usage, retired ones included; external agents' own spend is not visible. */
	readonly usage: SwarmUsage;
}

export function swarmSummary(state: SwarmState): SwarmSummary {
	const live = liveMembers(state);
	return {
		phase: state.swarm?.phase.kind ?? "none",
		workers: live.length,
		busy: live.filter((member) => member.activity.kind === "working").length,
		blocked: live.filter((member) => member.activity.kind === "blocked").length,
		unlandedChanges: membersAwaitingLanding(state).length,
		usage: swarmUsage(state),
	};
}

/**
 * Workers whose copies still hold changes that have not landed, restored retired workers included;
 * the end stage lists them.
 */
export const unlandedMembers = (state: SwarmState): MemberName[] =>
	membersAwaitingLanding(state).map((member) => member.name);

// ---------------------------------------------------------------------------
// Board queries

export interface BoardQuery {
	readonly from?: string;
	readonly mentions?: string;
	/** Oldest first from here. */
	readonly afterSeq?: number;
	/** Without `afterSeq`: the latest posts before this seq. */
	readonly beforeSeq?: number;
	/** Case-insensitive text search. */
	readonly query?: string;
	/** Default 20, at most 100. */
	readonly limit?: number;
}

export interface BoardPage {
	/** In seq order, with whole texts. */
	readonly posts: readonly Post[];
	/** More matching posts lie beyond this page in the direction it was read. */
	readonly hasMore: boolean;
}

export type PostAuthor = Participant | "system" | "user";

export function postAuthor(post: Post): PostAuthor {
	if (post.source === "system") return "system";
	if (post.source === "user-directive") return "user";
	return post.author;
}

/** Takes any run of posts in seq order, so an earlier swarm's record can be paged like the current one. */
export function queryBoard(state: Pick<SwarmState, "posts">, query: BoardQuery): BoardPage {
	const limit = Math.min(BOARD_READ_MAX_LIMIT, Math.max(1, Math.trunc(query.limit ?? BOARD_READ_DEFAULT_LIMIT)));
	const from = query.from?.replace(/^@/, "");
	const mentions = query.mentions?.replace(/^@/, "");
	const needle = query.query?.toLowerCase();
	const matches = (post: Post) =>
		(from === undefined || postAuthor(post) === from) &&
		(mentions === undefined || (post.to as readonly string[]).includes(mentions)) &&
		(needle === undefined || postText(post).toLowerCase().includes(needle));

	const posts: Post[] = [];
	if (query.afterSeq !== undefined) {
		for (let index = lowerBound(state.posts, query.afterSeq + 1); index < state.posts.length; index += 1) {
			const post = state.posts[index] as Post;
			if (!matches(post)) continue;
			if (posts.length === limit) return { posts, hasMore: true };
			posts.push(post);
		}
		return { posts, hasMore: false };
	}
	const end = query.beforeSeq === undefined ? state.posts.length : lowerBound(state.posts, query.beforeSeq);
	for (let index = end - 1; index >= 0; index -= 1) {
		const post = state.posts[index] as Post;
		if (!matches(post)) continue;
		if (posts.length === limit) return { posts: posts.reverse(), hasMore: true };
		posts.push(post);
	}
	return { posts: posts.reverse(), hasMore: false };
}

// ---------------------------------------------------------------------------
// Text delivered to models (contracts.md「提示词要点」: English)

/** The body of a post as a model reads it. */
export function postText(post: Post): string {
	switch (post.source) {
		case "model":
		case "auto-reply":
			return post.text;
		case "user-directive":
			return `The user messaged @${post.member} directly: "${post.excerpt}"`;
		case "system":
			return noticeText(post.notice, post.to);
	}
}

function noticeText(notice: SystemNotice, to: readonly Participant[]): string {
	switch (notice.kind) {
		case "all-idle":
			return "Every worker is idle and nothing is waiting to be delivered. Decide what happens next, or end the swarm with swarm_end.";
		case "long-command":
			return `@${notice.member}'s background command (${notice.label}) has been running for 30 minutes.`;
		case "sync-conflict":
			if (to.includes("coordinator"))
				return `@${notice.member} is retired and landing its restored changes hit conflicts in: ${notice.files.join(", ")}. Nothing reached your directory; the changes stay in its copy until the user decides at the end of the swarm.`;
			return `Syncing your working copy with the coordinator's directory hit conflicts in: ${notice.files.join(", ")}. Resolve them in your copy, then reply.`;
		case "landed":
			return `@${notice.member}'s changes landed (${notice.files.length} files${notice.verified ? "" : ", not verified"}).`;
		case "discarded":
			return `@${notice.member}'s changes were discarded; they can be restored from the landing record.`;
		case "restored":
			return `@${notice.member}'s discarded changes were restored by the user. @${notice.member} stays retired; land them with swarm_land; if any are left when you end the swarm, the user decides.`;
		case "retired":
			return `@${notice.member} was removed from the swarm.`;
	}
}

function intentLabel(post: Post): string {
	switch (post.source) {
		case "model":
			return post.intent;
		case "auto-reply":
			return post.outcome === "done" ? "reply" : "failed";
		case "system":
		case "user-directive":
			return "notice";
	}
}

function describeVisibleState(state: VisibleState, now: number): string {
	switch (state.kind) {
		case "working":
			return state.retry ? `working (retry ${state.retry.used}/${state.retry.max})` : "working";
		case "waiting": {
			const minutes = Math.max(0, Math.floor((now - state.wait.since) / 60_000));
			const what =
				state.wait.kind === "background-command" ? state.wait.label : `browser profile ${state.wait.profileId}`;
			return `waiting on ${what} for ${minutes} min`;
		}
		case "blocked":
			return state.reason.kind === "sync-conflict"
				? `blocked: sync conflict in ${state.reason.files.length} files`
				: `blocked: request failed (${state.reason.message})`;
		case "paused":
			return state.unfinishedTurn ? "paused mid-turn" : "paused";
		default:
			return state.kind;
	}
}

const clip = (text: string, max: number, seq: PostSeq) =>
	text.length <= max
		? text
		: `${text.slice(0, max)}\n[Cut at ${max} characters. Read the full text with board_read for post #${seq}.]`;

function formatPost(post: Post, max: number | null): string {
	const text = postText(post);
	const author = postAuthor(post);
	const body = max === null ? text : clip(text, max, post.seq);
	return `<board_post seq="${post.seq}" from="${author === "system" || author === "user" ? author : `@${author}`}" intent="${intentLabel(post)}">\n${body}\n</board_post>`;
}

/**
 * What goes into the coordinator's context when it is woken: the current roster
 * first, so it never forgets who is still in the swarm after compaction, then each
 * delivered post. Post bodies are cut at 4096 characters with a pointer to
 * `board_read`; the board keeps the whole text.
 */
export function formatCoordinatorDelivery(
	state: SwarmState,
	posts: readonly Post[],
	options: { readonly now: number; readonly clipChars?: number },
): string {
	const lines = rosterLines(state).map((line) => {
		const facts = [describeVisibleState(line.state, options.now)];
		if (line.unlandedChanges)
			facts.push(line.verified ? "unlanded changes, verified" : "unlanded changes, not verified");
		facts.push(`$${line.costTotal.toFixed(2)}`);
		return `- @${line.name} (${line.kind}): ${facts.join("; ")}`;
	});
	// A retired worker's restored changes still wait for the coordinator to land them.
	for (const member of membersAwaitingLanding(state)) {
		if (member.activity.kind !== "retired") continue;
		lines.push(`- @${member.name} (${member.kind}): retired; restored changes wait to land, not verified`);
	}
	const cost = swarmUsage(state).costTotal;
	const phase = state.swarm?.phase.kind ?? "none";
	const roster = [
		`<swarm_roster phase="${phase}" spent="$${cost.toFixed(2)}">`,
		...(lines.length ? lines : ["(no workers)"]),
		"</swarm_roster>",
		...taskLines(state),
	].join("\n");
	const max = options.clipChars ?? COORDINATOR_CLIP_CHARS;
	return [roster, ...posts.map((post) => formatPost(post, max))].join("\n\n");
}

/** The goal and plan, so the coordinator keeps them after compaction and remembers to mark what is done. */
function taskLines(state: SwarmState): string[] {
	const swarm = state.swarm;
	if (!swarm || (swarm.goal === null && swarm.tasks.length === 0)) return [];
	return [
		"<swarm_plan>",
		...(swarm.goal === null ? [] : [`Goal: ${swarm.goal}`]),
		...formatTasks(swarm.tasks),
		"</swarm_plan>",
	];
}

export function formatTasks(tasks: readonly SwarmTask[]): string[] {
	return tasks.map((task) => `- #${task.id} [${task.status}] ${task.title}${task.worker ? ` (@${task.worker})` : ""}`);
}

/** What goes into a worker's context at the start of a turn. Nothing is cut. */
export function formatWorkerDelivery(posts: readonly Post[], directives: readonly string[]): string {
	return [
		...posts.map((post) => formatPost(post, null)),
		...directives.map((text) => `<user_message>\n${text}\n</user_message>`),
	].join("\n\n");
}
