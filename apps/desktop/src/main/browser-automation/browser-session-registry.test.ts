import { describe, expect, it } from "vitest";
import { BrowserSessionRegistry } from "./browser-session-registry.js";

const PROFILE = { namespace: "browser", profileId: "work" };

function track<T>(promise: Promise<T>) {
	const state: { value?: T; error?: unknown; settled: boolean } = { settled: false };
	promise.then(
		(value) => Object.assign(state, { value, settled: true }),
		(error: unknown) => Object.assign(state, { error, settled: true }),
	);
	return state;
}

const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

describe("persistent profile turn lease", () => {
	it("gives the profile to one holder at a time and hands it on first come, first served", async () => {
		const registry = new BrowserSessionRegistry();
		const first = await registry.acquirePersistentProfileLease({ ...PROFILE, holder: "ada" });
		const second = track(registry.acquirePersistentProfileLease({ ...PROFILE, holder: "bo" }));
		const third = track(registry.acquirePersistentProfileLease({ ...PROFILE, holder: "cy" }));
		await flush();
		expect(second.settled).toBe(false);
		expect(third.settled).toBe(false);

		first.release();
		await flush();
		expect(second.settled).toBe(true);
		expect(third.settled).toBe(false);

		second.value?.release();
		await flush();
		expect(third.settled).toBe(true);
		third.value?.release();

		const again = track(registry.acquirePersistentProfileLease({ ...PROFILE, holder: "ada" }));
		await flush();
		expect(again.settled).toBe(true);
	});

	it("does not make the holder wait for itself, and passes on only after its last lease is released", async () => {
		const registry = new BrowserSessionRegistry();
		const outer = await registry.acquirePersistentProfileLease({ ...PROFILE, holder: "ada" });
		const inner = await registry.acquirePersistentProfileLease({ ...PROFILE, holder: "ada" });
		const other = track(registry.acquirePersistentProfileLease({ ...PROFILE, holder: "bo" }));

		inner.release();
		inner.release();
		await flush();
		expect(other.settled).toBe(false);

		outer.release();
		await flush();
		expect(other.settled).toBe(true);
	});

	it("keeps other profiles and namespaces independent", async () => {
		const registry = new BrowserSessionRegistry();
		await registry.acquirePersistentProfileLease({ ...PROFILE, holder: "ada" });
		const otherProfile = track(
			registry.acquirePersistentProfileLease({ namespace: "browser", profileId: "personal", holder: "bo" }),
		);
		const otherNamespace = track(
			registry.acquirePersistentProfileLease({ namespace: "plugin-x", profileId: "work", holder: "cy" }),
		);
		await flush();
		expect(otherProfile.settled).toBe(true);
		expect(otherNamespace.settled).toBe(true);
	});

	it("lists who waits for which profile, and drops a waiter that gives up", async () => {
		const registry = new BrowserSessionRegistry();
		const holder = await registry.acquirePersistentProfileLease({ ...PROFILE, holder: "ada" });
		const before = Date.now();
		const cancel = new AbortController();
		const bo = track(registry.acquirePersistentProfileLease({ ...PROFILE, holder: "bo", signal: cancel.signal }));
		const cy = track(registry.acquirePersistentProfileLease({ ...PROFILE, holder: "cy" }));

		const waiting = registry.listPersistentProfileLeaseWaiters();
		expect(waiting.map(({ holder: name, namespace, profileId }) => ({ name, namespace, profileId }))).toEqual([
			{ name: "bo", namespace: "browser", profileId: "work" },
			{ name: "cy", namespace: "browser", profileId: "work" },
		]);
		expect(waiting.every(({ since }) => since >= before && since <= Date.now())).toBe(true);

		cancel.abort(new Error("worker stopped"));
		await flush();
		expect(bo.error).toEqual(new Error("worker stopped"));
		expect(registry.listPersistentProfileLeaseWaiters().map(({ holder: name }) => name)).toEqual(["cy"]);

		holder.release();
		await flush();
		expect(cy.settled).toBe(true);
		expect(registry.listPersistentProfileLeaseWaiters()).toEqual([]);
	});

	it("refuses at once when the wait was already cancelled", async () => {
		const registry = new BrowserSessionRegistry();
		await registry.acquirePersistentProfileLease({ ...PROFILE, holder: "ada" });
		const cancel = new AbortController();
		cancel.abort(new Error("gone"));
		await expect(
			registry.acquirePersistentProfileLease({ ...PROFILE, holder: "bo", signal: cancel.signal }),
		).rejects.toThrow("gone");
		expect(registry.listPersistentProfileLeaseWaiters()).toEqual([]);
	});

	it("leaves the per-operation profile lock as it was: a lease does not block single operations", async () => {
		const registry = new BrowserSessionRegistry();
		await registry.acquirePersistentProfileLease({ ...PROFILE, holder: "ada" });
		const order: string[] = [];
		let releaseFirst: () => void = () => undefined;
		const first = registry.runPersistentProfileExclusive(PROFILE.namespace, PROFILE.profileId, async () => {
			order.push("first:start");
			await new Promise<void>((resolve) => {
				releaseFirst = resolve;
			});
			order.push("first:end");
		});
		const second = registry.runPersistentProfileExclusive(PROFILE.namespace, PROFILE.profileId, async () => {
			order.push("second");
		});
		await flush();
		expect(order).toEqual(["first:start"]);
		releaseFirst();
		await Promise.all([first, second]);
		expect(order).toEqual(["first:start", "first:end", "second"]);
	});
});
