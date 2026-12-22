import { afterEach, describe, expect, it } from "vitest";
import { createSwarmHarness, lastMessage, messageText, type Script, type SwarmHarness } from "./swarm-harness.js";

const harnesses: SwarmHarness[] = [];
afterEach(async () => {
	for (const harness of harnesses.splice(0)) await harness.dispose();
});

/** The coordinator spawns one worker with the given extra fields, then records the spawn result. */
function spawnWith(extra: Record<string, unknown>, spawnResults: string[]): Script {
	return ({ speaker, context }) => {
		if (speaker.kind === "worker") return { text: `DONE-${speaker.name}` };
		const last = lastMessage(context);
		if (last?.role === "toolResult") {
			spawnResults.push(messageText(last));
			return { text: "Waiting for the worker." };
		}
		if (spawnResults.length > 0) return { text: "Waiting for the worker." };
		return {
			toolCalls: [
				{
					id: "spawn",
					name: "swarm_spawn",
					arguments: {
						goal: "Ship it",
						workers: [{ name: "alpha", kind: "general", brief: "Review the README.", ...extra }],
					},
				},
			],
		};
	};
}

describe("swarm_spawn after agent profiles were retired (ADR-0186)", () => {
	it("refuses a worker that names an agent profile, and no worker starts", { timeout: 30_000 }, async () => {
		const spawnResults: string[] = [];
		const harness = await createSwarmHarness({ script: spawnWith({ agentProfile: "reviewer" }, spawnResults) });
		harnesses.push(harness);

		await harness.session.prompt("Get a review.");
		await harness.until(() => spawnResults.length > 0, "the spawn result");
		await harness.until(() => !harness.session.readState().isStreaming, "the coordinator to settle");

		expect(spawnResults[0]).toContain("agentProfile");
		expect(harness.calls.some(({ speaker }) => speaker.kind === "worker")).toBe(false);
		expect(harness.latestView() ?? null).toBeNull();
	});

	it(
		"starts the worker with only the swarm's own section when the role is in the brief",
		{ timeout: 30_000 },
		async () => {
			const spawnResults: string[] = [];
			const harness = await createSwarmHarness({ script: spawnWith({}, spawnResults) });
			harnesses.push(harness);

			await harness.session.prompt("Get a review.");
			await harness.until(
				() => harness.calls.some(({ speaker }) => speaker.kind === "worker"),
				"the worker to make a model call",
			);

			const workerPrompt =
				harness.calls.find(({ speaker }) => speaker.kind === "worker")?.context.systemPrompt ?? "";
			expect(workerPrompt).toContain("You are @alpha");
			const spawnTool = harness.calls[0]?.context.tools?.find((tool) => tool.name === "swarm_spawn");
			expect(JSON.stringify(spawnTool?.parameters)).not.toContain("agentProfile");
		},
	);
});
