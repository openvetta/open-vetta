import { describe, expect, it } from "vitest";
import {
	automaticRetryDelay,
	canRetryAutomatically,
	claimRetry,
	DEFAULT_AUTOMATIC_RETRIES,
	isRetryBudget,
	isRetryLimit,
	type RetryBudget,
} from "../src/index.js";

describe("retry budget", () => {
	it("gives work without a stored budget the documented default of two extra attempts", () => {
		expect(DEFAULT_AUTOMATIC_RETRIES).toBe(2);
		let work: { revision: number; budget: RetryBudget | undefined } = { revision: 0, budget: undefined };
		const claims: string[] = [];
		for (let attempt = 0; attempt < 3; attempt += 1) {
			const claim = claimRetry(work, work.revision, "automatic");
			claims.push(claim.kind);
			if (claim.kind === "claimed") work = { revision: work.revision + 1, budget: claim.budget };
		}
		expect(claims).toEqual(["claimed", "claimed", "exhausted"]);
	});

	it("counts two requests raised by the same failure once", () => {
		const work = { revision: 4, budget: { maxAutomaticRetries: 2, automaticRetries: 0 } };
		const first = claimRetry(work, 4, "automatic");
		expect(first).toEqual({ kind: "claimed", budget: { maxAutomaticRetries: 2, automaticRetries: 1 } });
		// The first claim was persisted, so the work is now at revision 5.
		const persisted = { revision: 5, budget: first.kind === "claimed" ? first.budget : undefined };
		expect(claimRetry(persisted, 4, "automatic")).toEqual({ kind: "stale" });
		expect(persisted.budget?.automaticRetries).toBe(1);
	});

	it("refills the budget when the user or an outside change asks for another run", () => {
		const spent = { revision: 1, budget: { maxAutomaticRetries: 2, automaticRetries: 2 } };
		expect(canRetryAutomatically(spent.budget)).toBe(false);
		expect(claimRetry(spent, 1, "user")).toEqual({
			kind: "claimed",
			budget: { maxAutomaticRetries: 2, automaticRetries: 0 },
		});
		expect(claimRetry(spent, 1, "external-change")).toMatchObject({ budget: { automaticRetries: 0 } });
	});

	it("turns automatic recovery off when the limit is zero", () => {
		const work = { revision: 0, budget: { maxAutomaticRetries: 0, automaticRetries: 0 } };
		expect(claimRetry(work, 0, "automatic")).toEqual({ kind: "exhausted" });
	});

	it("leaves the stored budget untouched when the caller names no trigger", () => {
		expect(claimRetry({ revision: 0, budget: undefined }, 0, undefined)).toEqual({
			kind: "claimed",
			budget: undefined,
		});
	});

	it("accepts limits from 0 to 10 and rejects malformed stored budgets", () => {
		expect([0, 10].every(isRetryLimit)).toBe(true);
		expect([-1, 11, 1.5, "2"].some(isRetryLimit)).toBe(false);
		expect(isRetryBudget({ maxAutomaticRetries: 3, automaticRetries: 1 })).toBe(true);
		expect(isRetryBudget({ maxAutomaticRetries: 3, automaticRetries: -1 })).toBe(false);
		expect(isRetryBudget({ maxAutomaticRetries: 11, automaticRetries: 0 })).toBe(false);
	});

	it("backs off exponentially up to 30 seconds and honours a provider delay up to 60 seconds", () => {
		expect([0, 1, 2, 10].map((retries) => automaticRetryDelay(retries))).toEqual([1_000, 2_000, 4_000, 30_000]);
		expect(automaticRetryDelay(0, 5_000)).toBe(5_000);
		expect(automaticRetryDelay(0, 120_000)).toBe(60_000);
		expect(automaticRetryDelay(0, -1)).toBe(0);
	});
});
