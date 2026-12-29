import type { SwarmSessionState } from "@shared/store/swarm-atoms";
import type { CodingAgentSwarmMemberView, CodingAgentSwarmView } from "@vetta/coding-agent/session-extensions";
import type { Post, VisibleState } from "@vetta/runtime-swarm";
import type {
	SwarmLandingVerdict,
	SwarmPostView,
	SwarmViewModel,
	SwarmWorkerStatus,
	SwarmWorkerView,
} from "@vetta-org/theme-ui/swarm";
import { swarmWorkerBrief } from "./swarm-timeline";

/** What the mapping needs from outside: the clock for waiting times and how to name a browser profile. */
export interface SwarmMappingContext {
	readonly now: number;
	/** 「浏览器配置 work」 in the user's language. */
	readonly browserProfile: (profileId: string) => string;
}

const minutesSince = (since: number, now: number) => Math.max(0, Math.floor((now - since) / 60_000));

/**
 * The kernel's visible state as the views draw it. A paused worker keeps no state of its own on screen
 * (the swarm-wide pause takes over every live bee), so it maps to idle.
 */
export function swarmWorkerStatus(state: VisibleState, context: SwarmMappingContext): SwarmWorkerStatus {
	switch (state.kind) {
		case "working":
			return state.retry
				? { kind: "working", retry: { attempt: state.retry.used, max: state.retry.max } }
				: { kind: "working" };
		case "waiting": {
			const wait = state.wait;
			const what = wait.kind === "background-command" ? wait.label : context.browserProfile(wait.profileId);
			return { kind: "waiting", waitingFor: { what, minutes: minutesSince(wait.since, context.now) } };
		}
		case "blocked":
			return {
				kind: "blocked",
				cause:
					state.reason.kind === "sync-conflict"
						? { kind: "sync-conflict", files: state.reason.files.length }
						: { kind: "request-failed" },
			};
		case "queued":
		case "idle":
		case "retired":
			return { kind: state.kind };
		case "paused":
			return { kind: "idle" };
	}
}

export function swarmWorkerView(member: CodingAgentSwarmMemberView, context: SwarmMappingContext): SwarmWorkerView {
	return {
		id: member.name,
		name: member.name,
		kind: member.kind,
		dispatchIndex: member.colorIndex,
		status: swarmWorkerStatus(member.state, context),
		todo: member.todoProgress,
		todos: member.todos,
		title: member.title,
		brief: null,
		costUsd: member.costTotal,
		unlandedFiles: member.unlandedFileCount,
		hasSession: member.sessionFile !== null,
		...(member.workingCopy?.kind === "claims" ? { sharedPaths: member.workingCopy.paths } : {}),
	};
}

/**
 * One board post as the board shows it. Reminders the kernel writes only for the coordinator
 * (everyone idle, a command running long) are not among the system posts the board shows.
 */
/** No verifier is the usual case and says nothing bad, so it stays apart from a verdict the changes outran. */
export function swarmLandingVerdict(landing: {
	readonly verified: boolean;
	readonly verdictOutdated: boolean;
}): SwarmLandingVerdict {
	return landing.verified ? "verified" : landing.verdictOutdated ? "outdated" : "none";
}

export function swarmPostView(post: Post): SwarmPostView | null {
	let view = postViews.get(post);
	if (view === undefined) {
		view = toPostView(post);
		postViews.set(post, view);
	}
	return view;
}

/** A post never changes once written, and the board is mapped again on every step of every worker. */
const postViews = new WeakMap<Post, SwarmPostView | null>();

function toPostView(post: Post): SwarmPostView | null {
	switch (post.source) {
		case "model":
			return {
				kind: "message",
				seq: post.seq,
				from: post.author,
				to: post.to,
				intent: post.intent,
				text: post.text,
			};
		case "auto-reply":
			return { kind: "message", seq: post.seq, from: post.author, to: post.to, intent: "reply", text: post.text };
		case "user-directive":
			return {
				kind: "system",
				seq: post.seq,
				event: { kind: "directive", worker: post.member, excerpt: post.excerpt },
			};
		case "system": {
			const notice = post.notice;
			switch (notice.kind) {
				case "landed":
					return {
						kind: "system",
						seq: post.seq,
						event: {
							kind: "landed",
							worker: notice.member,
							files: notice.files.length,
							verdict: swarmLandingVerdict(notice),
						},
					};
				case "discarded":
				case "retired":
					return { kind: "system", seq: post.seq, event: { kind: notice.kind, worker: notice.member } };
				case "sync-conflict":
					return {
						kind: "system",
						seq: post.seq,
						event: { kind: "conflict", worker: notice.member, files: notice.files.length },
					};
				case "all-idle":
				case "long-command":
				case "restored":
					return null;
			}
		}
	}
}

/** Everything the swarm views draw for one session, or null while the session has no swarm. */
export function toSwarmViewModel(state: SwarmSessionState, context: SwarmMappingContext): SwarmViewModel | null {
	const view = state.view;
	if (!view) return null;
	const running = view.phase.kind === "running";
	return {
		coordinator: { state: view.coordinator.kind === "working" ? "thinking" : "standby" },
		goal: view.goal,
		tasks: view.tasks,
		workers: view.members.map((member) => ({
			...swarmWorkerView(member, context),
			brief: swarmWorkerBrief(state.posts, member.name),
		})),
		paused: view.phase.kind === "paused",
		ended: view.phase.kind === "ended",
		totalCostUsd: view.costTotal,
		excludesExternalCost: view.mayExcludeExternalCost,
		posts: state.posts.flatMap((post) => swarmPostView(post) ?? []),
		callouts: running ? state.callouts.map(({ from, to, intent }) => ({ from, to, intent })) : [],
	};
}

/** Workers whose copies hold changes that have not landed: what the end stage asks about. */
export function swarmUnlandedWorkers(view: CodingAgentSwarmView, context: SwarmMappingContext): SwarmWorkerView[] {
	return view.members
		.filter((member) => member.unlandedFileCount > 0)
		.map((member) => swarmWorkerView(member, context));
}

/** Workers whose last turn the restart cut short: what the restart stage offers to continue. */
export function swarmUnfinishedWorkers(
	view: CodingAgentSwarmView,
	context: SwarmMappingContext,
): (SwarmWorkerView & { readonly task?: string })[] {
	return view.members
		.filter((member) => member.state.kind === "paused" && member.state.unfinishedTurn)
		.map((member) => ({ ...swarmWorkerView(member, context), ...(member.title ? { task: member.title } : {}) }));
}
