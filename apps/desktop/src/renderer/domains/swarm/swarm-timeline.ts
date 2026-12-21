import type { ToolCallBlock } from "@shared/store/atoms";
import type { CodingAgentSwarmView } from "@vetta/coding-agent/session-extensions";
import type { Post } from "@vetta/runtime-swarm";

/** The coordinator's tool that spawns workers; its first call opens the swarm. */
export const SWARM_SPAWN_TOOL = "swarm_spawn";

/** The swarm takes one card in the timeline, under the call that spawned its first worker. */
export function isSwarmCardAnchor(block: Pick<ToolCallBlock, "toolCallId">, view: CodingAgentSwarmView): boolean {
	return view.originToolCallId !== null && block.toolCallId === view.originToolCallId;
}

/** The brief the coordinator gave a worker: its first post on the board addressed to it. */
export function swarmWorkerBrief(posts: readonly Post[], worker: string): string | null {
	for (const post of posts) {
		if (post.source === "model" && post.author === "coordinator" && (post.to as readonly string[]).includes(worker)) {
			return post.text;
		}
	}
	return null;
}

/** What the user told a worker directly, and the worker's answer once it has one. */
export interface SwarmDirectExchange {
	/** The seq of the post that closes the exchange: the reply, or the notice while it is pending. */
	readonly key: number;
	readonly worker: string;
	/** The start of the user's message, as the kernel quoted it to the coordinator. */
	readonly instruction: string;
	readonly reply: string | null;
}

/**
 * The user's direct messages to workers and the replies sent back to the user, in board order. A reply
 * answers every message the user sent that worker since its last reply: the kernel may fold them into
 * one piece of work.
 */
export function swarmDirectExchanges(posts: readonly Post[]): SwarmDirectExchange[] {
	const exchanges: SwarmDirectExchange[] = [];
	const waiting = new Map<string, { seq: number; excerpts: string[] }>();
	for (const post of posts) {
		if (post.source === "user-directive") {
			const pending = waiting.get(post.member);
			if (pending) pending.excerpts.push(post.excerpt);
			else waiting.set(post.member, { seq: post.seq, excerpts: [post.excerpt] });
			continue;
		}
		if (post.source !== "auto-reply" || !(post.to as readonly string[]).includes("user")) continue;
		const pending = waiting.get(post.author);
		waiting.delete(post.author);
		exchanges.push({
			key: post.seq,
			worker: post.author,
			instruction: pending?.excerpts.join(" / ") ?? "",
			reply: post.text,
		});
	}
	for (const [worker, pending] of waiting) {
		exchanges.push({ key: pending.seq, worker, instruction: pending.excerpts.join(" / "), reply: null });
	}
	return exchanges.sort((a, b) => a.key - b.key);
}
