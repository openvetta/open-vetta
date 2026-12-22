import type { MemberName, WaitReason } from "@vetta/runtime-swarm";
import type { CodingAgentSwarmHostPort, CodingAgentSwarmLease } from "../contracts/index.js";

export interface SwarmBrowserProfile {
	/** The browser automation namespace the profile belongs to. */
	readonly namespace: string;
	readonly profileId: string;
}

export type SwarmBrowserProfileWait = Extract<WaitReason, { kind: "browser-profile" }>;

interface Holding {
	readonly leases: Map<string, CodingAgentSwarmLease>;
	/** Aborts the acquisitions still waiting; a new holding starts with the worker's next turn. */
	readonly stop: AbortController;
	wait: SwarmBrowserProfileWait | undefined;
}

/**
 * core-model.md「共享资源」: a worker holds a persistent browser profile from its first use until its
 * turn ends, so two workers' steps never interleave on the same logged-in pages. While another
 * worker holds it, the worker's turn stays open and shows as waiting; the kernel still counts it as
 * working, so the wait neither frees its slot nor looks like a stuck swarm.
 */
export class SwarmBrowserProfiles {
	private readonly holdings = new Map<MemberName, Holding>();

	constructor(
		private readonly options: {
			readonly host?: CodingAgentSwarmHostPort;
			readonly now: () => number;
			/** Called whenever a wait starts or ends, so the view can show it. */
			readonly changed: () => void;
		},
	) {}

	/** Resolves once `worker` holds the profile for the rest of its turn; rejects if its turn ends first. */
	async hold(worker: MemberName, holder: string, profile: SwarmBrowserProfile): Promise<void> {
		const host = this.options.host;
		if (!host) return;
		const key = JSON.stringify([profile.namespace, profile.profileId]);
		const holding = this.holdingOf(worker);
		if (holding.leases.has(key)) return;
		holding.wait = { kind: "browser-profile", profileId: profile.profileId, since: this.options.now() };
		this.options.changed();
		try {
			const lease = await host.acquireBrowserProfileLease({ ...profile, holder, signal: holding.stop.signal });
			if (holding.stop.signal.aborted || this.holdings.get(worker) !== holding) {
				lease.release();
				throw new Error(`@${worker}'s turn ended before browser profile ${profile.profileId} was free`);
			}
			holding.leases.set(key, lease);
		} finally {
			if (holding.wait?.profileId === profile.profileId) holding.wait = undefined;
			this.options.changed();
		}
	}

	/** What each worker waits for right now. */
	waits(): ReadonlyMap<MemberName, SwarmBrowserProfileWait> {
		const waits = new Map<MemberName, SwarmBrowserProfileWait>();
		for (const [worker, holding] of this.holdings) if (holding.wait) waits.set(worker, holding.wait);
		return waits;
	}

	/** Lets go of everything held or awaited by workers whose turn is over. */
	releaseUnless(working: (worker: MemberName) => boolean): void {
		for (const worker of [...this.holdings.keys()]) if (!working(worker)) this.release(worker);
	}

	releaseAll(): void {
		for (const worker of [...this.holdings.keys()]) this.release(worker);
	}

	private release(worker: MemberName): void {
		const holding = this.holdings.get(worker);
		if (!holding) return;
		this.holdings.delete(worker);
		holding.stop.abort(new Error(`@${worker}'s turn ended`));
		for (const lease of holding.leases.values()) lease.release();
		if (holding.wait) this.options.changed();
	}

	private holdingOf(worker: MemberName): Holding {
		const existing = this.holdings.get(worker);
		if (existing) return existing;
		const created: Holding = { leases: new Map(), stop: new AbortController(), wait: undefined };
		this.holdings.set(worker, created);
		return created;
	}
}
