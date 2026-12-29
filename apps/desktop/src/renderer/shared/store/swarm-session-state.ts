import { shareStructure } from "@shared/lib/share-structure";
import type { CodingAgentSwarmView } from "@vetta/coding-agent/session-extensions";
import type { Post } from "@vetta/runtime-swarm";

/** A member asked or told another one something, and the target has not started on it yet. */
export interface SwarmCalloutState {
	readonly seq: number;
	readonly from: string;
	readonly to: string;
	readonly intent: "question" | "inform";
	/**
	 * The target was seen not working since the post arrived. A target that was already busy keeps
	 * running the turn it was in; only its next start picks the post up.
	 */
	readonly armed: boolean;
}

/** One coordinator session's swarm as the renderer knows it. */
export interface SwarmSessionState {
	readonly view: CodingAgentSwarmView | null;
	/** Oldest first, without gaps: each post's seq is one more than the previous one's. */
	readonly posts: readonly Post[];
	readonly callouts: readonly SwarmCalloutState[];
}

export const EMPTY_SWARM_SESSION: SwarmSessionState = { view: null, posts: [], callouts: [] };

export const lastLoadedSeq = (state: SwarmSessionState): number => state.posts.at(-1)?.seq ?? 0;

/** The view knows of posts the renderer has not loaded: the board must be read from the last loaded one. */
export const hasMissingPosts = (state: SwarmSessionState): boolean =>
	state.view !== null && state.view.lastPostSeq > lastLoadedSeq(state);

function isWorking(view: CodingAgentSwarmView, member: string): boolean | undefined {
	if (member === "coordinator") return view.coordinator.kind === "working";
	const found = view.members.find((candidate) => candidate.name === member);
	if (!found || found.state.kind === "retired") return undefined;
	return found.state.kind === "working";
}

/** Appends the posts that continue the loaded run; anything after a gap waits for the board to be read. */
function appendContiguous(posts: readonly Post[], incoming: readonly Post[]): readonly Post[] {
	let next: Post[] | null = null;
	let last = posts.at(-1)?.seq ?? 0;
	for (const post of [...incoming].sort((a, b) => a.seq - b.seq)) {
		if (post.seq <= last) continue;
		if (post.seq !== last + 1) break;
		next ??= [...posts];
		next.push(post);
		last = post.seq;
	}
	return next ?? posts;
}

function calloutsOf(post: Post, view: CodingAgentSwarmView | null): SwarmCalloutState[] {
	if (post.source !== "model") return [];
	return post.to
		.filter((to) => to !== "all" && to !== post.author)
		.map((to) => ({
			seq: post.seq,
			from: post.author,
			to,
			intent: post.intent,
			armed: view ? isWorking(view, to) === false : true,
		}));
}

/**
 * A new view replaces the old one, keeping the parts that did not change: the main process pushes the whole
 * view for every step of every worker, and most pushes touch one member. No swarm (null) or a new swarm starts from nothing. An ended swarm keeps its board. */
export function applySwarmView(state: SwarmSessionState, view: CodingAgentSwarmView | null): SwarmSessionState {
	if (view === null) return EMPTY_SWARM_SESSION;
	const sameSwarm = state.view?.swarmId === view.swarmId;
	const kept = sameSwarm ? state.callouts : [];
	const callouts = kept.flatMap((callout) => {
		const working = isWorking(view, callout.to);
		if (working === undefined || (working && callout.armed)) return [];
		return [working || callout.armed ? callout : { ...callout, armed: true }];
	});
	return shareStructure(state, {
		view,
		posts: sameSwarm ? state.posts : [],
		callouts,
	});
}

/**
 * Post increments pushed while the swarm runs. They also start call-outs; a target's own later post
 * means it has started on whatever it was asked, so its call-outs end there.
 */
export function applySwarmPosts(state: SwarmSessionState, incoming: readonly Post[]): SwarmSessionState {
	const posts = appendContiguous(state.posts, incoming);
	if (posts === state.posts) return state;
	const added = posts.slice(state.posts.length);
	let callouts = state.callouts;
	for (const post of added) {
		const author = post.source === "model" || post.source === "auto-reply" ? post.author : null;
		callouts = [...callouts.filter((callout) => callout.to !== author), ...calloutsOf(post, state.view)];
	}
	return { ...state, posts, callouts };
}

/** A page read from the board to close a gap: history, so it starts no call-outs. */
export function applySwarmBoardPage(state: SwarmSessionState, page: readonly Post[]): SwarmSessionState {
	const posts = appendContiguous(state.posts, page);
	return posts === state.posts ? state : { ...state, posts };
}
