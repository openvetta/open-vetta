import type { CodingAgentSwarmMemberView, CodingAgentSwarmView } from "@vetta/coding-agent/session-extensions";

/** Swarm views as the coordinator session pushes them, for remote mirror tests. */
export function swarmMember(
	name: string,
	colorIndex: number,
	state: CodingAgentSwarmMemberView["state"],
	extra: Partial<CodingAgentSwarmMemberView> = {},
): CodingAgentSwarmMemberView {
	return {
		name,
		kind: "general",
		title: null,
		colorIndex,
		hiveSlot: colorIndex,
		state,
		unlandedChanges: false,
		verified: false,
		todoProgress: null,
		costTotal: 0,
		model: null,
		sessionFile: `/sessions/${name}.jsonl`,
		workingCopy: { kind: "copy", copyKind: "git-worktree" },
		spawnedAt: 1,
		...extra,
	};
}

export function swarmView(
	members: readonly CodingAgentSwarmMemberView[],
	phase: CodingAgentSwarmView["phase"] = { kind: "running" },
	costTotal = 0,
): CodingAgentSwarmView {
	return {
		swarmId: "swarm-1" as CodingAgentSwarmView["swarmId"],
		phase,
		coordinator: { kind: "idle" },
		members,
		costTotal,
		lastPostSeq: 0,
		landings: [],
	};
}
