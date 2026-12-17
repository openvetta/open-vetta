import { expect } from "vitest";
import {
	beginTurn,
	completeTurn,
	DEFAULT_SWARM_LIMITS,
	EMPTY_SWARM_STATE,
	type MemberName,
	type Participant,
	parseMemberName,
	routePost,
	type SpawnWorkerInput,
	type SwarmContext,
	type SwarmDecision,
	type SwarmEvent,
	type SwarmLimits,
	type SwarmState,
	spawnWorkers,
	swarmId,
	type TurnEnd,
	type TurnStart,
} from "../../src/index.js";

export function memberName(raw: string): MemberName {
	const parsed = parseMemberName(raw);
	if (!parsed.ok) throw new Error(`bad name ${raw}`);
	return parsed.name;
}

export const readonlyWorker = (name: string, brief = `brief for ${name}`): SpawnWorkerInput => ({
	name,
	kind: "readonly",
	brief,
});

export const verifier = (name: string, brief = `verify for ${name}`): SpawnWorkerInput => ({
	name,
	kind: "verifier",
	brief,
});

export const generalWorker = (name: string, hash = `clean-${name}`): SpawnWorkerInput => ({
	name,
	kind: "general",
	brief: `build for ${name}`,
	workingCopy: {
		kind: "copy",
		id: `copy-${name}`,
		copyKind: "git-worktree",
		path: `/copies/${name}`,
		cwd: `/copies/${name}`,
		hash,
	},
});

type Settled = { readonly ok: true } & SwarmDecision;

/**
 * Plays the host: applies each decision the way the runtime would (persist the
 * events, keep the new state) and keeps the whole log for replay checks.
 */
export class Harness {
	state: SwarmState = EMPTY_SWARM_STATE;
	readonly log: SwarmEvent[] = [];
	now = 1_000;
	limits: SwarmLimits;

	constructor(limits: Partial<SwarmLimits> = {}) {
		this.limits = { ...DEFAULT_SWARM_LIMITS, ...limits };
	}

	get ctx(): SwarmContext {
		return { now: this.now, limits: this.limits };
	}

	apply<T extends SwarmDecision>(decision: T): T {
		this.state = decision.state;
		this.log.push(...decision.events);
		return decision;
	}

	/** Applies a result that must have succeeded. */
	ok<T extends { readonly ok: boolean }>(result: T): Extract<T, Settled> {
		if (!result.ok) expect.fail(`expected ok, got ${JSON.stringify((result as { error?: unknown }).error)}`);
		return this.apply(result as unknown as Extract<T, Settled>);
	}

	spawn(...workers: SpawnWorkerInput[]) {
		return this.ok(
			spawnWorkers(
				this.state,
				{ requestedBy: "coordinator", swarmId: swarmId(`swarm-${this.now}`), workers },
				this.ctx,
			),
		);
	}

	begin(participant: Participant | string): TurnStart {
		return this.apply(beginTurn(this.state, participant as Participant, this.ctx)).turn;
	}

	/** Starts every participant a decision woke, the way the host does. */
	beginAll(wake: readonly Participant[]): Record<string, TurnStart> {
		const turns: Record<string, TurnStart> = {};
		for (const participant of wake) turns[participant] = this.begin(participant);
		return turns;
	}

	end(participant: Participant | string, finalText = `done by ${participant}`, extra: Partial<TurnEnd> = {}) {
		return this.apply(
			completeTurn(this.state, { participant: participant as Participant, finalText, ...extra }, this.ctx),
		);
	}

	post(author: Participant | string, to: string[], intent: "question" | "inform", text = `${intent} from ${author}`) {
		return this.ok(routePost(this.state, { author: author as Participant, to, intent, text }, this.ctx));
	}

	member(name: string) {
		const member = this.state.members.get(memberName(name));
		if (!member) throw new Error(`no member ${name}`);
		return member;
	}

	activity(name: string) {
		return this.member(name).activity.kind;
	}

	lastPost() {
		return this.state.posts.at(-1);
	}

	/** Spawns, ends the coordinator's spawning turn, and starts the workers. */
	startSwarm(...workers: SpawnWorkerInput[]) {
		const spawned = this.spawn(...workers);
		this.end("coordinator", "spawned");
		this.beginAll(spawned.wake);
		return spawned;
	}
}
