import { afterEach, describe, expect, it } from "vitest";
import { createSwarmHarness, lastMessage, messageText, type Script, type SwarmHarness } from "./swarm-harness.js";

const harnesses: SwarmHarness[] = [];
afterEach(async () => {
	for (const harness of harnesses.splice(0)) await harness.dispose();
});

/** The coordinator spawns one worker that draws on `agentProfile`, then records the spawn result. */
function spawnWithProfile(agentProfile: string, spawnResults: string[]): Script {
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
					arguments: { workers: [{ name: "alpha", kind: "general", brief: "Review the README.", agentProfile }] },
				},
			],
		};
	};
}

describe("a worker spawned with an agent profile", () => {
	it("works with the profile's persona ahead of its swarm section", { timeout: 30_000 }, async () => {
		const spawnResults: string[] = [];
		const harness = await createSwarmHarness({
			script: spawnWithProfile("reviewer", spawnResults),
			agentProfiles: {
				reviewer: {
					name: "Reviewer",
					systemPrompt: "PERSONA: you review with a sharp eye for naming.",
					skills: null,
					mcpServers: null,
				},
			},
		});
		harnesses.push(harness);

		await harness.session.prompt("Get a review.");
		await harness.until(
			() => harness.calls.some(({ speaker }) => speaker.kind === "worker"),
			"the worker to make a model call",
		);

		const workerPrompt = harness.calls.find(({ speaker }) => speaker.kind === "worker")?.context.systemPrompt ?? "";
		expect(workerPrompt).toContain("PERSONA: you review with a sharp eye for naming.");
		expect(workerPrompt.indexOf("PERSONA:")).toBeLessThan(workerPrompt.indexOf("You are @alpha"));
	});

	it("is refused with the unknown id named, and no worker starts", { timeout: 30_000 }, async () => {
		const spawnResults: string[] = [];
		const harness = await createSwarmHarness({ script: spawnWithProfile("ghost", spawnResults) });
		harnesses.push(harness);

		await harness.session.prompt("Get a review.");
		await harness.until(() => spawnResults.length > 0, "the spawn result");
		await harness.until(() => !harness.session.readState().isStreaming, "the coordinator to settle");

		expect(spawnResults[0]).toContain('No agent profile has the id "ghost"');
		expect(harness.calls.some(({ speaker }) => speaker.kind === "worker")).toBe(false);
		expect(harness.latestView() ?? null).toBeNull();
	});
});
