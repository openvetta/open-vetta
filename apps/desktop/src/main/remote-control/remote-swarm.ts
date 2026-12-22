import type { CodingAgentSwarmMemberView, CodingAgentSwarmView } from "@vetta/coding-agent/session-extensions";
import type { RemoteSwarmMember, RemoteSwarmMemberState, RemoteSwarmView } from "@vetta/remote-control";

/**
 * The swarm a phone shows: members, their state and spend, how much waits to land, and whether a
 * decision waits on the desktop. Working copies, landings, record files and the board stay there.
 */
export function toRemoteSwarm(view: CodingAgentSwarmView | null): RemoteSwarmView | null {
	if (!view || view.phase.kind === "ended") return null;
	return {
		phase: view.phase.kind,
		...(view.phase.kind === "paused" ? { pauseReason: view.phase.reason } : {}),
		costTotal: view.costTotal,
		mayExcludeExternalCost: view.mayExcludeExternalCost,
		unlandedFileCount: view.unlandedFileCount,
		members: view.members.map(toRemoteMember),
	};
}

function toRemoteMember(member: CodingAgentSwarmMemberView): RemoteSwarmMember {
	return {
		name: member.name,
		colorIndex: member.colorIndex,
		state: toRemoteState(member.state),
		...(member.todoProgress ? { todo: { done: member.todoProgress.done, total: member.todoProgress.total } } : {}),
		costTotal: member.costTotal,
	};
}

function toRemoteState(state: CodingAgentSwarmMemberView["state"]): RemoteSwarmMemberState {
	switch (state.kind) {
		case "working":
			return state.retry
				? { kind: "working", retry: { used: state.retry.used, max: state.retry.max } }
				: { kind: "working" };
		case "waiting":
			return state.wait.kind === "background-command"
				? { kind: "waiting", on: "command", label: state.wait.label, since: state.wait.since }
				: { kind: "waiting", on: "browser", since: state.wait.since };
		case "blocked":
			return state.reason.kind === "sync-conflict"
				? { kind: "blocked", reason: "sync-conflict", files: state.reason.files.length }
				: { kind: "blocked", reason: "request-failed" };
		case "paused":
			return { kind: "paused" };
		case "idle":
		case "queued":
		case "retired":
			return { kind: state.kind };
	}
}
