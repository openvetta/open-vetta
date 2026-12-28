// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { launchTerminalAtomFamily, revealTabAtomFamily, SCOPED_TAB_ATOM_CACHE_LIMIT } from "./tab-commands";

describe("scoped tab atom caches", () => {
	it("reuses atoms while scopes are hot and evicts the least recently used past the cap", () => {
		const prefix = `lru-scope-${process.pid}-`;
		const firstReveal = revealTabAtomFamily(`${prefix}reveal-0`);
		expect(revealTabAtomFamily(`${prefix}reveal-0`)).toBe(firstReveal);
		for (let index = 1; index <= SCOPED_TAB_ATOM_CACHE_LIMIT; index++) {
			revealTabAtomFamily(`${prefix}reveal-${index}`);
		}
		expect(revealTabAtomFamily(`${prefix}reveal-0`)).not.toBe(firstReveal);

		const firstLaunch = launchTerminalAtomFamily(`${prefix}launch-0`);
		for (let index = 1; index <= SCOPED_TAB_ATOM_CACHE_LIMIT; index++) {
			launchTerminalAtomFamily(`${prefix}launch-${index}`);
		}
		expect(launchTerminalAtomFamily(`${prefix}launch-0`)).not.toBe(firstLaunch);
	});
});
