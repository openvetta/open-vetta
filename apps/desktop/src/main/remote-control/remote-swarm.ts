import type { CodingAgentSwarmMemberView, CodingAgentSwarmView } from "@vetta/coding-agent/session-extensions";
import type {
	RemoteSwarmDetail,
	RemoteSwarmLanding,
	RemoteSwarmMember,
	RemoteSwarmMemberDetail,
	RemoteSwarmMemberState,
	RemoteSwarmPost,
	RemoteSwarmVerdict,
	RemoteSwarmView,
} from "@vetta/remote-control";
import type { Landing, Post } from "@vetta/runtime-swarm";

/** Landed paths one view carries, the newest landings first: the whole view goes out on every change. */
const MAX_VIEW_FILES = 600;

/**
 * The swarm a phone's card shows: members, their state and spend, how much waits to land, and whether a
 * decision waits. This is all a phone without the swarm panel gets, so an ended swarm is no swarm.
 */
export function toRemoteSwarm(view: CodingAgentSwarmView | null): RemoteSwarmView | null {
	if (!view || view.phase.kind === "ended") return null;
	return { ...toRemoteView(view), members: view.members.map(toRemoteMember) };
}

/**
 * The swarm a phone's panel shows, an ended one included. Session files, working copies, snapshots and
 * error text stay on the desktop: a worker's record is asked for by the worker's name.
 */
export function toRemoteSwarmDetail(view: CodingAgentSwarmView | null): RemoteSwarmView | null {
	if (!view) return null;
	return {
		...toRemoteView(view),
		members: view.members.map((member) => ({ ...toRemoteMember(member), detail: toMemberDetail(member) })),
		detail: toDetail(view),
	};
}

function toRemoteView(view: CodingAgentSwarmView): Omit<RemoteSwarmView, "members" | "detail"> {
	return {
		phase: view.phase.kind,
		...(view.phase.kind === "paused" ? { pauseReason: view.phase.reason } : {}),
		costTotal: view.costTotal,
		mayExcludeExternalCost: view.mayExcludeExternalCost,
		unlandedFileCount: view.unlandedFileCount,
	};
}

function toDetail(view: CodingAgentSwarmView): RemoteSwarmDetail {
	return {
		swarmId: view.swarmId,
		startedAt: view.startedAt,
		goal: view.goal,
		tasks: view.tasks.map(({ id, title, worker, status }) => ({ id, title, worker, status })),
		queen: view.coordinator.kind === "working" ? "thinking" : "standby",
		lastPostSeq: view.lastPostSeq,
		landings: toRemoteLandings(view.landings),
		earlier: view.earlierSwarms.map(({ swarmId, startedAt, endedAt }) => ({ swarmId, startedAt, endedAt })),
	};
}

function toRemoteLandings(landings: readonly Landing[]): RemoteSwarmLanding[] {
	let room = MAX_VIEW_FILES;
	return [...landings]
		.sort((a, b) => b.at - a.at)
		.map((landing): RemoteSwarmLanding => {
			const all = landing.kind === "landed" ? landing.files : [];
			const files = all.slice(0, room);
			room -= files.length;
			return {
				id: landing.id,
				worker: landing.member,
				at: landing.at,
				kind: landing.kind,
				reverted: landing.status === "undone" || landing.status === "restored",
				verdict: landing.kind === "landed" ? verdictOf(landing) : "none",
				files,
				fileCount: all.length,
			};
		})
		.reverse();
}

function verdictOf(landing: { readonly verified: boolean; readonly verdictOutdated: boolean }): RemoteSwarmVerdict {
	return landing.verified ? "verified" : landing.verdictOutdated ? "outdated" : "none";
}

function toMemberDetail(member: CodingAgentSwarmMemberView): RemoteSwarmMemberDetail {
	return {
		kind: member.kind,
		title: member.title,
		todos: member.todos.map(({ content, status }) => ({ content, status })),
		unlandedFiles: member.unlandedFileCount,
		...(member.workingCopy?.kind === "claims" ? { sharedPaths: member.workingCopy.paths } : {}),
		hasRecord: member.sessionFile !== null,
		unfinished: member.state.kind === "paused" && member.state.unfinishedTurn,
	};
}

/** Null for the reminders the kernel writes only for the queen, which the desktop's board leaves out too. */
export function toRemotePost(post: Post): RemoteSwarmPost | null {
	const base = { seq: post.seq, at: post.at };
	switch (post.source) {
		case "model":
			return { ...base, kind: "message", from: post.author, to: post.to, intent: post.intent, text: post.text };
		case "auto-reply":
			return { ...base, kind: "message", from: post.author, to: post.to, intent: "reply", text: post.text };
		case "user-directive":
			return { ...base, kind: "event", event: "directive", worker: post.member, excerpt: post.excerpt };
		case "system": {
			const notice = post.notice;
			switch (notice.kind) {
				case "landed":
					return {
						...base,
						kind: "event",
						event: "landed",
						worker: notice.member,
						files: notice.files.length,
						verdict: verdictOf(notice),
					};
				case "discarded":
				case "retired":
					return { ...base, kind: "event", event: notice.kind, worker: notice.member };
				case "sync-conflict":
					return { ...base, kind: "event", event: "conflict", worker: notice.member, files: notice.files.length };
				case "all-idle":
				case "long-command":
				case "restored":
					return null;
			}
		}
	}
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
