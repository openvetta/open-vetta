import type { CodingAgentSwarmView } from "@vetta/coding-agent/session-extensions";
import type { BoardQuery, Post } from "@vetta/runtime-swarm";
import { type Atom, atom, type PrimitiveAtom, useAtomValue, type useStore } from "jotai";
import type { SwarmBoardPage } from "@/shared/swarm-ipc";
import {
	applySwarmBoardPage,
	applySwarmPosts,
	applySwarmView,
	EMPTY_SWARM_SESSION,
	hasMissingPosts,
	lastLoadedSeq,
	type SwarmSessionState,
} from "./swarm-session-state";

export * from "./swarm-session-state";

const swarmAtoms = new Map<string, PrimitiveAtom<SwarmSessionState>>();
const noSessionAtom: Atom<SwarmSessionState> = atom(() => EMPTY_SWARM_SESSION);

/**
 * One coordinator session's swarm. Each session has its own atom: an update in one session only
 * re-renders components that read that session.
 */
export function swarmSessionAtom(sessionId: string): PrimitiveAtom<SwarmSessionState> {
	let sessionAtom = swarmAtoms.get(sessionId);
	if (!sessionAtom) {
		sessionAtom = atom(EMPTY_SWARM_SESSION);
		swarmAtoms.set(sessionId, sessionAtom);
	}
	return sessionAtom;
}

export function useSwarmSession(sessionId: string | null | undefined): SwarmSessionState {
	return useAtomValue(sessionId ? swarmSessionAtom(sessionId) : noSessionAtom);
}

const swarmViewAtoms = new Map<string, Atom<CodingAgentSwarmView | null>>();
const noViewAtom: Atom<CodingAgentSwarmView | null> = atom(() => null);

/** Only the swarm's view, without its board: a new post does not re-render what reads this. */
export function swarmViewAtom(sessionId: string): Atom<CodingAgentSwarmView | null> {
	let viewAtom = swarmViewAtoms.get(sessionId);
	if (!viewAtom) {
		viewAtom = atom((get) => get(swarmSessionAtom(sessionId)).view);
		swarmViewAtoms.set(sessionId, viewAtom);
	}
	return viewAtom;
}

export function useSwarmView(sessionId: string | null | undefined): CodingAgentSwarmView | null {
	return useAtomValue(sessionId ? swarmViewAtom(sessionId) : noViewAtom);
}

/** Workers can be messaged and stopped: there is a swarm and it has not ended. An ended one is only for review. */
export const isSwarmLive = (view: CodingAgentSwarmView | null): view is CodingAgentSwarmView =>
	view !== null && view.phase.kind !== "ended";

export type SwarmUpdate =
	| { readonly kind: "view"; readonly view: CodingAgentSwarmView | null }
	| { readonly kind: "posts"; readonly posts: readonly Post[] };

type FrameScheduler = (flush: () => void) => void;

const nextFrame: FrameScheduler = (flush) => {
	if (typeof requestAnimationFrame === "function") requestAnimationFrame(() => flush());
	else setTimeout(flush, 16);
};

/** How far one gap is read before giving up until the next update; 100 posts a page. */
const MAX_BACKFILL_PAGES = 50;
const PAGE_SIZE = 100;

export interface SwarmPublisherOptions {
	readonly readBoardPage: (sessionId: string, query: BoardQuery) => Promise<SwarmBoardPage>;
	readonly schedule?: FrameScheduler;
}

/**
 * Where swarm observations enter the store. Updates within one frame are applied together, so a burst
 * of posts re-renders once. When the view knows of posts the renderer has not loaded (it subscribed
 * late, or an increment went missing), the board is read from the last loaded post until the gap closes.
 */
export function createSwarmPublisher(
	store: Pick<ReturnType<typeof useStore>, "get" | "set">,
	{ readBoardPage, schedule = nextFrame }: SwarmPublisherOptions,
): (sessionId: string, update: SwarmUpdate) => void {
	const pending = new Map<string, SwarmUpdate[]>();
	const reading = new Set<string>();

	const backfill = async (sessionId: string) => {
		reading.add(sessionId);
		const sessionAtom = swarmSessionAtom(sessionId);
		try {
			for (let page = 0; page < MAX_BACKFILL_PAGES; page++) {
				const state = store.get(sessionAtom);
				if (!hasMissingPosts(state)) return;
				const swarmId = state.view?.swarmId;
				const result = await readBoardPage(sessionId, { afterSeq: lastLoadedSeq(state), limit: PAGE_SIZE });
				const current = store.get(sessionAtom);
				if (current.view?.swarmId !== swarmId) return;
				const next = applySwarmBoardPage(current, result.posts);
				store.set(sessionAtom, next);
				if (next === current) return;
			}
		} catch (error) {
			console.warn("[swarm] reading the board failed", error);
		} finally {
			reading.delete(sessionId);
		}
	};

	const flush = () => {
		const batches = [...pending];
		pending.clear();
		for (const [sessionId, updates] of batches) {
			const sessionAtom = swarmSessionAtom(sessionId);
			let state = store.get(sessionAtom);
			for (const update of updates) {
				state = update.kind === "view" ? applySwarmView(state, update.view) : applySwarmPosts(state, update.posts);
			}
			store.set(sessionAtom, state);
			if (hasMissingPosts(state) && !reading.has(sessionId)) void backfill(sessionId);
		}
	};

	return (sessionId, update) => {
		if (pending.size === 0) schedule(flush);
		const updates = pending.get(sessionId);
		if (updates) updates.push(update);
		else pending.set(sessionId, [update]);
	};
}
