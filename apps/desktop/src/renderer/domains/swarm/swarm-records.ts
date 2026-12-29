import type { CodingAgentEarlierSwarm, CodingAgentSwarmView } from "@vetta/coding-agent/session-extensions";

/** An ended swarm of the session, as its line in the conversation shows it. */
export type SwarmRecordSummary = Pick<
	CodingAgentEarlierSwarm,
	"swarmId" | "endedAt" | "goal" | "tasks" | "workerCount"
>;

/** Every swarm of the session that has ended, oldest first; the latest one only once it is over. */
export function endedSwarmRecords(view: CodingAgentSwarmView | null): readonly SwarmRecordSummary[] {
	if (!view) return [];
	if (view.phase.kind !== "ended") return view.earlierSwarms;
	const { swarmId, goal, tasks, members, phase } = view;
	return [...view.earlierSwarms, { swarmId, endedAt: phase.at, goal, tasks, workerCount: members.length }];
}

interface PlacedItem {
	readonly id: string;
	readonly kind: string;
	readonly timestamp?: number;
}

/**
 * The message each ended swarm's line goes under: the last one before the user next spoke after it ended, so
 * the line stays with the turn that finished the swarm. A swarm that ended before the loaded history is left out.
 */
export function placeSwarmRecords(
	items: readonly PlacedItem[],
	records: readonly Pick<SwarmRecordSummary, "swarmId" | "endedAt">[],
): ReadonlyMap<string, string> {
	const placed = new Map<string, string>();
	const loadedFrom = items[0]?.timestamp ?? 0;
	for (const { swarmId, endedAt } of records) {
		if (endedAt < loadedFrom) continue;
		const next = items.findIndex((item) => item.kind === "user" && (item.timestamp ?? 0) > endedAt);
		const anchor = next < 0 ? items.at(-1) : items[next - 1];
		if (anchor) placed.set(swarmId, anchor.id);
	}
	return placed;
}
