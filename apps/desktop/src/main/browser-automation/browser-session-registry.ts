import { randomUUID } from "node:crypto";
import type { BrowserSession, BrowserSessionProfile, BrowserSource } from "@vetta-org/capability-sdk";
import type { BrowserSessionRecord, BrowserSessionResources } from "./contracts.js";
import { BrowserAutomationError } from "./contracts.js";

interface ManagedBrowserSessionRecord extends BrowserSessionRecord {
	operationTail: Promise<void>;
}

/** A turn-long hold on a persistent profile. Releasing twice is harmless. */
export interface BrowserProfileLease {
	release(): void;
}

/** Someone waiting for a persistent profile another holder has. */
export interface BrowserProfileLeaseWaiter {
	readonly namespace: string;
	readonly profileId: string;
	readonly holder: string;
	readonly since: number;
}

interface ProfileLeaseWaiter extends BrowserProfileLeaseWaiter {
	grant(): void;
}

interface ProfileLeaseState {
	holder: string;
	/** Leases the holder has open; the profile passes on when the last one is released. */
	openLeases: number;
	readonly waiters: ProfileLeaseWaiter[];
}

export class BrowserSessionRegistry {
	private readonly records = new Map<string, ManagedBrowserSessionRecord>();
	private readonly profileOperationTails = new Map<string, Promise<void>>();
	private readonly profileLeases = new Map<string, ProfileLeaseState>();

	create(input: {
		namespace: string;
		source: BrowserSource;
		profile: BrowserSessionProfile;
		headed: boolean;
		allowedHosts: readonly string[];
		resources: BrowserSessionResources;
		sessionId?: string;
	}): BrowserSessionRecord {
		const session: BrowserSession = {
			id: input.sessionId ?? `vetta-${randomUUID()}`,
			source: input.source,
			profile: input.profile,
			headed: input.headed,
			status: "ready",
			createdAt: Date.now(),
		};
		const record: ManagedBrowserSessionRecord = {
			namespace: input.namespace,
			session,
			allowedHosts: [...input.allowedHosts],
			revision: 0,
			currentUrl: "about:blank",
			resources: input.resources,
			operationTail: Promise.resolve(),
		};
		this.records.set(session.id, record);
		return record;
	}

	get(namespace: string, sessionId: string): BrowserSessionRecord {
		const record = this.records.get(sessionId);
		if (!record) throw new BrowserAutomationError("session_not_found", "Browser session was not found");
		if (record.namespace !== namespace) {
			throw new BrowserAutomationError("session_forbidden", "Browser session belongs to another namespace");
		}
		return record;
	}

	findPersistentProfile(namespace: string, profileId: string): BrowserSessionRecord | undefined {
		return [...this.records.values()].find(
			(record) =>
				record.namespace === namespace &&
				record.session.profile.type === "persistent" &&
				record.session.profile.id === profileId,
		);
	}

	async runExclusive<T>(
		namespace: string,
		sessionId: string,
		operation: (record: BrowserSessionRecord) => Promise<T>,
	): Promise<T> {
		const record = this.get(namespace, sessionId) as ManagedBrowserSessionRecord;
		let release: () => void = () => undefined;
		const next = new Promise<void>((resolve) => {
			release = resolve;
		});
		const previous = record.operationTail;
		record.operationTail = previous.catch(() => undefined).then(() => next);
		await previous.catch(() => undefined);
		try {
			return await operation(record);
		} finally {
			release();
		}
	}

	async runPersistentProfileExclusive<T>(
		namespace: string,
		profileId: string,
		operation: () => Promise<T>,
	): Promise<T> {
		const key = JSON.stringify([namespace, profileId]);
		const previous = this.profileOperationTails.get(key) ?? Promise.resolve();
		let release: () => void = () => undefined;
		const current = new Promise<void>((resolve) => {
			release = resolve;
		});
		const tail = previous.then(() => current);
		this.profileOperationTails.set(key, tail);
		await previous;
		try {
			return await operation();
		} finally {
			release();
			if (this.profileOperationTails.get(key) === tail) this.profileOperationTails.delete(key);
		}
	}

	/**
	 * Holds a persistent profile for a whole turn, so steps from two swarm workers never interleave
	 * on the same logged-in pages; the per-operation lock above only covers one call. One holder at a
	 * time; the holder may acquire again. Others wait first come, first served until `signal` aborts.
	 */
	acquirePersistentProfileLease(input: {
		namespace: string;
		profileId: string;
		holder: string;
		signal?: AbortSignal;
	}): Promise<BrowserProfileLease> {
		if (input.signal?.aborted) return Promise.reject(input.signal.reason);
		const key = JSON.stringify([input.namespace, input.profileId]);
		const state = this.profileLeases.get(key);
		if (!state) {
			this.profileLeases.set(key, { holder: input.holder, openLeases: 1, waiters: [] });
			return Promise.resolve(this.createProfileLease(key));
		}
		if (state.holder === input.holder) {
			state.openLeases += 1;
			return Promise.resolve(this.createProfileLease(key));
		}
		return new Promise<BrowserProfileLease>((resolve, reject) => {
			const onAbort = () => {
				const index = state.waiters.indexOf(waiter);
				if (index !== -1) state.waiters.splice(index, 1);
				reject(input.signal?.reason);
			};
			const waiter: ProfileLeaseWaiter = {
				namespace: input.namespace,
				profileId: input.profileId,
				holder: input.holder,
				since: Date.now(),
				grant: () => {
					input.signal?.removeEventListener("abort", onAbort);
					resolve(this.createProfileLease(key));
				},
			};
			state.waiters.push(waiter);
			input.signal?.addEventListener("abort", onAbort, { once: true });
		});
	}

	/** Who is waiting for which persistent profile, oldest first per profile. */
	listPersistentProfileLeaseWaiters(): readonly BrowserProfileLeaseWaiter[] {
		return [...this.profileLeases.values()].flatMap((state) =>
			state.waiters.map(({ namespace, profileId, holder, since }) => ({ namespace, profileId, holder, since })),
		);
	}

	private createProfileLease(key: string): BrowserProfileLease {
		let released = false;
		return {
			release: () => {
				if (released) return;
				released = true;
				const state = this.profileLeases.get(key);
				if (!state) return;
				state.openLeases -= 1;
				if (state.openLeases > 0) return;
				const next = state.waiters.shift();
				if (!next) {
					this.profileLeases.delete(key);
					return;
				}
				state.holder = next.holder;
				state.openLeases = 1;
				next.grant();
			},
		};
	}

	delete(namespace: string, sessionId: string): BrowserSessionRecord {
		const record = this.get(namespace, sessionId);
		this.records.delete(sessionId);
		return record;
	}

	list(): readonly BrowserSessionRecord[] {
		return [...this.records.values()];
	}
}
