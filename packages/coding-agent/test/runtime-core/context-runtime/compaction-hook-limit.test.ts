import type { HookDispatchOutcome } from "@vetta/ecosystem-adapter/hooks";
import { describe, expect, it } from "vitest";
import { runCompactionHook } from "../../../src/compaction/runtime/compaction-hook-limit.js";

describe("runCompactionHook", () => {
	it("returns the outcome of a hook that finishes in time", async () => {
		const outcome = await runCompactionHook(async () => OUTCOME, new AbortController().signal, 50);

		expect(outcome).toBe(OUTCOME);
	});

	it("aborts a hook that runs past the limit and carries on as if it returned nothing", async () => {
		let hookSignal: AbortSignal | undefined;

		const outcome = await runCompactionHook(
			(signal) => {
				hookSignal = signal;
				return new Promise<HookDispatchOutcome>(() => undefined);
			},
			new AbortController().signal,
			10,
		);

		expect(outcome).toBeUndefined();
		expect(hookSignal?.aborted).toBe(true);
	});

	it("still rejects when the caller cancels", async () => {
		const caller = new AbortController();
		const pending = runCompactionHook(() => new Promise<HookDispatchOutcome>(() => undefined), caller.signal, 1_000);

		caller.abort(new Error("turn cancelled"));

		await expect(pending).rejects.toThrow("turn cancelled");
	});
});

const OUTCOME = { shouldBlock: true, blockReason: "blocked", runs: [] } as unknown as HookDispatchOutcome;
