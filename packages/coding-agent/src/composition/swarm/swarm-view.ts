import {
	hasUnlandedChanges,
	isVerified,
	type Member,
	type MemberName,
	mayExcludeExternalCost,
	type Post,
	type SwarmState,
	swarmUsage,
	unlandedFileCount,
	userVisibleState,
	type WaitReason,
} from "@vetta/runtime-swarm";
import type {
	CodingAgentSwarmMemberCopy,
	CodingAgentSwarmMemberView,
	CodingAgentSwarmView,
} from "./swarm-session-extension-contract.js";

/** Workers waiting mid-turn for a browser profile; the kernel still counts them as working. */
export type SwarmBrowserProfileWaits = ReadonlyMap<MemberName, Extract<WaitReason, { kind: "browser-profile" }>>;

const NO_WAITS: SwarmBrowserProfileWaits = new Map();

/** The UI's whole view of a swarm; null when there is none or it ended. */
export function projectSwarmView(
	state: SwarmState,
	costPauseLimit: number | null,
	browserWaits: SwarmBrowserProfileWaits = NO_WAITS,
): CodingAgentSwarmView | null {
	const swarm = state.swarm;
	if (!swarm || swarm.phase.kind === "ended") return null;
	const members = [...state.members.values()].map((member) => projectMember(state, member, browserWaits));
	return {
		swarmId: swarm.id,
		originToolCallId: swarm.originToolCallId,
		phase: swarm.phase,
		coordinator: swarm.coordinator,
		members,
		costTotal: swarmUsage(state).costTotal,
		costPauseLimit,
		mayExcludeExternalCost: mayExcludeExternalCost(state),
		unlandedFileCount: members.reduce((total, member) => total + member.unlandedFileCount, 0),
		lastPostSeq: state.posts.at(-1)?.seq ?? 0,
		landings: [...state.landings.values()],
	};
}

function projectMember(
	state: SwarmState,
	member: Member,
	browserWaits: SwarmBrowserProfileWaits,
): CodingAgentSwarmMemberView {
	const phase = state.swarm?.phase ?? { kind: "running" };
	const browserWait = member.activity.kind === "working" ? browserWaits.get(member.name) : undefined;
	return {
		name: member.name,
		kind: member.kind,
		title: member.title,
		colorIndex: member.colorIndex,
		hiveSlot: member.hiveSlot,
		state: browserWait ? { kind: "waiting", wait: browserWait } : userVisibleState(member, phase),
		unlandedChanges: hasUnlandedChanges(member),
		unlandedFileCount: member.activity.kind === "retired" ? 0 : unlandedFileCount(member),
		verified: isVerified(state, member),
		todoProgress: member.todoProgress,
		costTotal: member.usage.costTotal,
		model: member.model,
		sessionFile: member.session?.file ?? null,
		workingCopy: projectCopy(member),
		spawnedAt: member.spawnedAt,
	};
}

function projectCopy(member: Member): CodingAgentSwarmMemberCopy | null {
	const copy = member.workingCopy;
	if (!copy) return null;
	return copy.kind === "copy" ? { kind: "copy", copyKind: copy.copyKind } : { kind: "claims", paths: copy.paths };
}

export interface SwarmViewPublisherOptions {
	readonly publishView: (view: CodingAgentSwarmView | null) => void;
	readonly publishPosts: (posts: readonly Post[]) => void;
	/** How long changes gather before one push; about a frame. */
	readonly delayMs?: number;
	readonly costPauseLimit?: number | null;
	readonly readBrowserWaits?: () => SwarmBrowserProfileWaits;
}

/**
 * Pushes the view whole and the board as increments, coalescing every change made within one
 * frame into one push of each.
 */
export class SwarmViewPublisher {
	private timer: ReturnType<typeof setTimeout> | undefined;
	private latest: SwarmState | undefined;
	private lastView = "";
	private lastSeq = 0;
	private swarmId: string | undefined;

	constructor(private readonly options: SwarmViewPublisherOptions) {}

	/** Starts from a state the UI can read on its own (a restored session), without pushing it. */
	reset(state: SwarmState): void {
		this.swarmId = state.swarm?.id;
		this.lastSeq = state.posts.at(-1)?.seq ?? 0;
		this.lastView = JSON.stringify(
			projectSwarmView(state, this.options.costPauseLimit ?? null, this.options.readBrowserWaits?.()),
		);
	}

	changed(state: SwarmState): void {
		this.latest = state;
		this.timer ??= setTimeout(() => this.flush(), this.options.delayMs ?? 16);
	}

	flush(): void {
		if (this.timer) clearTimeout(this.timer);
		this.timer = undefined;
		const state = this.latest;
		this.latest = undefined;
		if (!state) return;
		if (state.swarm?.id !== this.swarmId) {
			this.swarmId = state.swarm?.id;
			this.lastSeq = 0;
		}
		const view = projectSwarmView(state, this.options.costPauseLimit ?? null, this.options.readBrowserWaits?.());
		const serialized = JSON.stringify(view);
		if (serialized !== this.lastView) {
			this.lastView = serialized;
			this.options.publishView(view);
		}
		const fresh = state.posts.filter((post) => post.seq > this.lastSeq);
		if (fresh.length > 0) {
			this.lastSeq = fresh.at(-1)?.seq ?? this.lastSeq;
			this.options.publishPosts(fresh);
		}
	}
}
