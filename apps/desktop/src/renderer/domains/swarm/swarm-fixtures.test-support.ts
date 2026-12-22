import {
	CODING_AGENT_SWARM_POSTS_OBSERVATION,
	CODING_AGENT_SWARM_VIEW_OBSERVATION,
	type CodingAgentSwarmMemberView,
	type CodingAgentSwarmView,
} from "@vetta/coding-agent/session-extensions";
import type { SessionEvent } from "@vetta/runtime-core";
import { sessionExtensionObservation } from "@vetta/runtime-core/session-extensions";
import type { Post, SystemNotice } from "@vetta/runtime-swarm";

/** Synthetic swarm data shaped like the frozen session extension contract; the runtime is not needed. */
export function swarmMember(
	name: string,
	overrides: Partial<CodingAgentSwarmMemberView> = {},
): CodingAgentSwarmMemberView {
	return {
		name,
		kind: "general",
		title: null,
		colorIndex: 0,
		hiveSlot: 0,
		state: { kind: "idle" },
		unlandedChanges: false,
		unlandedFileCount: 0,
		verified: false,
		todoProgress: null,
		todos: [],
		costTotal: 0,
		model: null,
		sessionFile: `/sessions/.subagents/${name}.jsonl`,
		workingCopy: { kind: "copy", copyKind: "git-worktree" },
		spawnedAt: 1_000,
		...overrides,
	};
}

export function swarmView(overrides: Partial<CodingAgentSwarmView> = {}): CodingAgentSwarmView {
	return {
		swarmId: "swarm-1",
		originToolCallId: "spawn-1",
		goal: null,
		tasks: [],
		startedAt: 1_000,
		phase: { kind: "running" },
		coordinator: { kind: "idle" },
		members: [],
		costTotal: 0,
		costPauseLimit: null,
		mayExcludeExternalCost: false,
		unlandedFileCount: 0,
		lastPostSeq: 0,
		landings: [],
		earlierSwarms: [],
		...overrides,
	};
}

export function modelPost(
	seq: number,
	author: string,
	to: readonly string[],
	intent: "question" | "inform",
	text: string,
): Post {
	return { seq, at: seq, source: "model", author, to, intent, text } as unknown as Post;
}

export function autoReply(seq: number, author: string, to: readonly string[], text: string): Post {
	return { seq, at: seq, source: "auto-reply", author, to, workIds: [1], outcome: "done", text } as unknown as Post;
}

export function systemPost(seq: number, notice: SystemNotice | Record<string, unknown>): Post {
	return { seq, at: seq, source: "system", to: ["coordinator"], notice } as unknown as Post;
}

export function directivePost(seq: number, member: string, excerpt: string): Post {
	return { seq, at: seq, source: "user-directive", to: ["coordinator"], member, excerpt } as unknown as Post;
}

function extensionEvent(sessionId: string, observation: object): SessionEvent {
	return {
		schemaVersion: 1,
		channel: "runtime",
		sessionId,
		eventId: `event-${Math.random()}`,
		timestamp: 1,
		source: "extension",
		...observation,
	} as unknown as SessionEvent;
}

export const swarmViewEvent = (sessionId: string, view: CodingAgentSwarmView | null): SessionEvent =>
	extensionEvent(sessionId, sessionExtensionObservation(CODING_AGENT_SWARM_VIEW_OBSERVATION, view));

export const swarmPostsEvent = (sessionId: string, posts: readonly Post[]): SessionEvent =>
	extensionEvent(sessionId, sessionExtensionObservation(CODING_AGENT_SWARM_POSTS_OBSERVATION, posts));
