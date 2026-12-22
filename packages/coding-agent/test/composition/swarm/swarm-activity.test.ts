import { afterEach, describe, expect, it } from "vitest";
import { assistantTurns, createSwarmHarness, type SwarmHarness } from "./swarm-harness.js";

const harnesses: SwarmHarness[] = [];
afterEach(async () => {
	for (const harness of harnesses.splice(0)) await harness.dispose();
});

/** One read-only worker whose reply takes `delayMs`; the coordinator sends it out and rests. */
async function restingCoordinator(delayMs: number): Promise<SwarmHarness> {
	const harness = await createSwarmHarness({
		script: ({ speaker, context }) => {
			if (speaker.kind === "worker") return { text: "DONE", delayMs };
			if (assistantTurns(context) > 0) return { text: "Resting." };
			return {
				toolCalls: [
					{
						id: "spawn",
						name: "swarm_spawn",
						arguments: {
							goal: "Look around",
							workers: [{ name: "alpha", kind: "readonly", brief: "Look around." }],
						},
					},
				],
			};
		},
	});
	harnesses.push(harness);
	await harness.session.prompt("Send one worker.");
	await harness.until(() => !harness.session.readState().isStreaming, "the coordinator to rest");
	return harness;
}

const reported = (harness: SwarmHarness) => harness.activities.map(({ working }) => working);

describe("telling the host that workers are at work", () => {
	it("says so while the coordinator rests, and takes it back when the last worker is done", async () => {
		const harness = await restingCoordinator(1_500);
		expect(reported(harness)).toEqual([true]);
		expect(harness.activities[0]?.coordinatorSessionId).toBe(harness.session.sessionId);
		await harness.until(() => harness.activities.length > 1, "@alpha to finish");
		expect(reported(harness)).toEqual([true, false]);
	});

	it("takes it back when the session closes with a worker still at work", async () => {
		const harness = await restingCoordinator(60_000);
		await harness.reopen();
		expect(reported(harness)).toEqual([true, false]);
	});
});
