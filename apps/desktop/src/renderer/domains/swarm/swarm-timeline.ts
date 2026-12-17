import type { ToolCallBlock } from "@shared/store/atoms";
import type { CodingAgentSwarmView } from "@vetta/coding-agent/session-extensions";
import type { Post } from "@vetta/runtime-swarm";

/** The coordinator's tool that spawns workers; its first call opens the swarm. */
export const SWARM_SPAWN_TOOL = "swarm_spawn";

function spawnedNames(args: Record<string, unknown>): string[] {
	const workers = args.workers;
	if (!Array.isArray(workers)) return [];
	return workers.flatMap((worker) =>
		typeof worker === "object" && worker !== null && typeof (worker as { name?: unknown }).name === "string"
			? [(worker as { name: string }).name.replace(/^@/, "")]
			: [],
	);
}

/**
 * The swarm takes one card in the timeline, under the call that spawned its first worker. The view does
 * not carry that call's id, so the call is recognised by the first worker's name: names are unique
 * within a swarm, and a call that started after the worker was spawned cannot have spawned it.
 */
export function isSwarmCardAnchor(
	block: Pick<ToolCallBlock, "toolName" | "args" | "status" | "startedAt">,
	view: CodingAgentSwarmView,
): boolean {
	if (block.toolName !== SWARM_SPAWN_TOOL || block.status === "error" || block.status === "cancelled") return false;
	const first = view.members.reduce<CodingAgentSwarmView["members"][number] | undefined>(
		(earliest, member) => (!earliest || member.colorIndex < earliest.colorIndex ? member : earliest),
		undefined,
	);
	if (!first || !spawnedNames(block.args).includes(first.name)) return false;
	return block.startedAt === undefined || block.startedAt <= first.spawnedAt;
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
