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
		unlandedFileCount: 0,
		verified: false,
		todoProgress: null,
		todos: [],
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
	extra: Partial<CodingAgentSwarmView> = {},
): CodingAgentSwarmView {
	return {
		swarmId: "swarm-1" as CodingAgentSwarmView["swarmId"],
		originToolCallId: "spawn-1",
		goal: null,
		tasks: [],
		startedAt: 1_000,
		phase,
		coordinator: { kind: "idle" },
		members,
		costTotal,
		costPauseLimit: null,
		mayExcludeExternalCost: false,
		unlandedFileCount: 0,
		lastPostSeq: 0,
		landings: [],
		earlierSwarms: [],
		...extra,
	};
}
