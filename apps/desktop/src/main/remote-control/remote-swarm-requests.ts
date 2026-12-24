import {
	CODING_AGENT_SWARM_BOARD_PAGE,
	CODING_AGENT_SWARM_END,
	CODING_AGENT_SWARM_READ_EARLIER,
	CODING_AGENT_SWARM_READ_VIEW,
	CODING_AGENT_SWARM_RESTORE_DISCARD,
	CODING_AGENT_SWARM_RESUME_AFTER_RESTART,
	CODING_AGENT_SWARM_UNDO_LANDING,
	type CodingAgentSwarmActionResult,
	type CodingAgentSwarmView,
} from "@vetta/coding-agent/session-extensions";
import type {
	RemoteSwarmActionResult,
	RemoteSwarmBoardPage,
	RemoteSwarmPost,
	RemoteSwarmRecord,
	RemoteSwarmUpdate,
} from "@vetta/remote-control";
import type { HistoryEntry, RuntimeHost } from "@vetta/runtime-core";
import { BOARD_READ_MAX_LIMIT, type BoardPage, type BoardQuery, type Post, queryBoard } from "@vetta/runtime-swarm";
import { RemoteOperationError } from "./remote-error-mapping.js";
import { toRemotePost, toRemoteSwarmDetail } from "./remote-swarm.js";
import { PAGE_BUDGET_BYTES, pageTranscript, toTranscript } from "./remote-transcript.js";

export type RemoteSwarmRuntime = Pick<RuntimeHost, "hasSessionExtension" | "invokeSessionExtension"> & {
	readSessionHistoryFromFile(path: string): Promise<{ history: HistoryEntry[] }>;
};

const DEFAULT_BOARD_LIMIT = 40;
const MAX_ID_CHARS = 200;
/** What one post keeps when it alone is past a page's budget. */
const OVERSIZED_POST_CHARS = 40_000;

const EMPTY_BOARD: BoardPage = { posts: [], hasMore: false };

function invalid(field: string): never {
	throw new RemoteOperationError("invalid_frame", `${field} is invalid`);
}

function idOf(value: unknown, field: string): string {
	if (typeof value !== "string" || !value || value.length > MAX_ID_CHARS) invalid(field);
	return value;
}

function seqOf(value: unknown, field: string): number | undefined {
	if (value === undefined) return undefined;
	if (typeof value !== "number" || !Number.isSafeInteger(value) || value < 0) invalid(field);
	return value;
}

/** One swarm of a session: the current one, or an earlier one read from its own record. */
interface SwarmSource {
	readonly view: CodingAgentSwarmView;
	readonly board: (query: BoardQuery) => Promise<BoardPage>;
}

async function openSwarm(runtime: RemoteSwarmRuntime, sessionId: string, swarmId: unknown): Promise<SwarmSource> {
	const wanted = swarmId === undefined ? undefined : idOf(swarmId, "swarmId");
	const view = runtime.hasSessionExtension(sessionId, CODING_AGENT_SWARM_READ_VIEW)
		? await runtime.invokeSessionExtension(sessionId, CODING_AGENT_SWARM_READ_VIEW, undefined)
		: null;
	if (view && (wanted === undefined || wanted === view.swarmId)) {
		return {
			view,
			board: async (query) =>
				runtime.hasSessionExtension(sessionId, CODING_AGENT_SWARM_BOARD_PAGE)
					? await runtime.invokeSessionExtension(sessionId, CODING_AGENT_SWARM_BOARD_PAGE, query)
					: EMPTY_BOARD,
		};
	}
	const record =
		wanted !== undefined && runtime.hasSessionExtension(sessionId, CODING_AGENT_SWARM_READ_EARLIER)
			? await runtime.invokeSessionExtension(sessionId, CODING_AGENT_SWARM_READ_EARLIER, { swarmId: wanted })
			: null;
	if (!record) throw new RemoteOperationError("not_found", "Swarm was not found");
	return { view: record.view, board: async (query) => queryBoard({ posts: record.posts }, query) };
}

export async function readEarlierSwarm(
	runtime: RemoteSwarmRuntime,
	sessionId: string,
	payload: Record<string, unknown>,
): Promise<RemoteSwarmUpdate> {
	const { view } = await openSwarm(runtime, sessionId, idOf(payload.swarmId, "swarmId"));
	return { swarm: toRemoteSwarmDetail(view) };
}

export async function readSwarmBoard(
	runtime: RemoteSwarmRuntime,
	sessionId: string,
	payload: Record<string, unknown>,
): Promise<RemoteSwarmBoardPage> {
	const afterSeq = seqOf(payload.afterSeq, "afterSeq");
	const beforeSeq = seqOf(payload.beforeSeq, "beforeSeq");
	const limit = Math.min(BOARD_READ_MAX_LIMIT, Math.max(1, seqOf(payload.limit, "limit") ?? DEFAULT_BOARD_LIMIT));
	const { board } = await openSwarm(runtime, sessionId, payload.swarmId);
	const page = await board({
		limit,
		...(afterSeq === undefined ? {} : { afterSeq }),
		...(beforeSeq === undefined ? {} : { beforeSeq }),
	});
	return fitBoardPage(page, afterSeq === undefined ? "older" : "newer");
}

/** Cuts a page to one frame from the end it is read towards, so the next request carries on from there. */
function fitBoardPage(page: BoardPage, direction: "older" | "newer"): RemoteSwarmBoardPage {
	const kept: Post[] = [];
	const posts: RemoteSwarmPost[] = [];
	let bytes = 0;
	const inReadingOrder = direction === "newer" ? page.posts : [...page.posts].reverse();
	for (const post of inReadingOrder) {
		const remote = fitPost(toRemotePost(post));
		const size = remote ? Buffer.byteLength(JSON.stringify(remote)) : 0;
		if (kept.length > 0 && bytes + size > PAGE_BUDGET_BYTES) break;
		kept.push(post);
		if (remote) posts.push(remote);
		bytes += size;
	}
	if (direction === "older") {
		kept.reverse();
		posts.reverse();
	}
	const first = kept[0];
	const last = kept.at(-1);
	return {
		posts,
		range: first && last ? { first: first.seq, last: last.seq } : null,
		hasMore: page.hasMore || kept.length < page.posts.length,
	};
}

function fitPost(post: RemoteSwarmPost | null): RemoteSwarmPost | null {
	if (post?.kind !== "message" || post.text.length <= OVERSIZED_POST_CHARS) return post;
	return { ...post, text: `${post.text.slice(0, OVERSIZED_POST_CHARS)}…` };
}

export async function readSwarmRecord(
	runtime: RemoteSwarmRuntime,
	sessionId: string,
	payload: Record<string, unknown>,
): Promise<RemoteSwarmRecord> {
	const worker = idOf(payload.worker, "worker");
	const { view, board } = await openSwarm(runtime, sessionId, payload.swarmId);
	const member = view.members.find((candidate) => candidate.name === worker);
	if (!member) throw new RemoteOperationError("not_found", "Worker was not found");
	// The queen's first message to a worker is what it was sent out with.
	const { posts } = await board({ from: "coordinator", mentions: worker, afterSeq: 0, limit: 1 });
	const first = fitPost(posts[0] ? toRemotePost(posts[0]) : null);
	const brief = first?.kind === "message" ? first.text : null;
	if (!member.sessionFile) return { brief, entries: [], hasMore: false };
	const { history } = await runtime.readSessionHistoryFromFile(member.sessionFile);
	const page = pageTranscript(toTranscript(history), {
		limit: typeof payload.limit === "number" ? payload.limit : DEFAULT_BOARD_LIMIT,
		before: payload.before,
	});
	return { brief, entries: page.entries, hasMore: page.hasMore };
}

/**
 * The user's own decisions, as the desktop's panel and stages take them. The kernel still refuses what the
 * swarm's state does not allow; its reason stays here, since the phone only has to say it did not happen.
 */
export async function runSwarmAction(
	runtime: RemoteSwarmRuntime,
	sessionId: string,
	payload: Record<string, unknown>,
): Promise<RemoteSwarmActionResult> {
	switch (payload.kind) {
		case "continue":
			if (!runtime.hasSessionExtension(sessionId, CODING_AGENT_SWARM_RESUME_AFTER_RESTART)) break;
			return outcomeOf(
				await runtime.invokeSessionExtension(sessionId, CODING_AGENT_SWARM_RESUME_AFTER_RESTART, {
					decision: "continue",
				}),
			);
		case "end": {
			const unlanded = payload.unlanded;
			if (unlanded !== undefined && unlanded !== "land" && unlanded !== "discard") invalid("unlanded");
			if (!runtime.hasSessionExtension(sessionId, CODING_AGENT_SWARM_END)) break;
			return outcomeOf(
				await runtime.invokeSessionExtension(
					sessionId,
					CODING_AGENT_SWARM_END,
					unlanded === undefined ? {} : { choice: { kind: unlanded === "land" ? "land-all" : "discard-all" } },
				),
			);
		}
		case "undo_landing": {
			const landingId = idOf(payload.landingId, "landingId");
			if (!runtime.hasSessionExtension(sessionId, CODING_AGENT_SWARM_UNDO_LANDING)) break;
			return outcomeOf(
				await runtime.invokeSessionExtension(sessionId, CODING_AGENT_SWARM_UNDO_LANDING, { landingId }),
			);
		}
		case "restore_discard": {
			const landingId = idOf(payload.landingId, "landingId");
			if (!runtime.hasSessionExtension(sessionId, CODING_AGENT_SWARM_RESTORE_DISCARD)) break;
			return outcomeOf(
				await runtime.invokeSessionExtension(sessionId, CODING_AGENT_SWARM_RESTORE_DISCARD, { landingId }),
			);
		}
		default:
			invalid("kind");
	}
	return { outcome: "refused" };
}

function outcomeOf(result: CodingAgentSwarmActionResult): RemoteSwarmActionResult {
	if (result.ok) return { outcome: "done" };
	return { outcome: result.error === "needs-user-choice" ? "needs_choice" : "refused" };
}
