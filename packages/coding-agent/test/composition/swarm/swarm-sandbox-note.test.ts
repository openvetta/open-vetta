import { afterEach, describe, expect, it } from "vitest";
import { contextText, createSwarmHarness, type ModelCall, type SwarmHarness } from "./swarm-harness.js";

const harnesses: SwarmHarness[] = [];
afterEach(async () => {
	for (const harness of harnesses.splice(0)) await harness.dispose();
});

const CREDENTIALS = "cannot read system credentials";
const ASK_NETWORK = 'sandbox_permissions: "network"';
const ASK_UNSANDBOXED = 'sandbox_permissions: "unsandboxed"';

/** Runs one swarm with one worker and returns what the coordinator and the worker were shown. */
async function shownToModels(executionMode: "sandbox" | "full-access") {
	const harness = await createSwarmHarness({
		executionMode,
		script: ({ speaker, context }) => {
			if (speaker.kind === "worker") return { text: "DONE-alpha" };
			const spawned = context.messages.some(
				(message) => message.role === "assistant" && JSON.stringify(message.content).includes("swarm_spawn"),
			);
			return spawned
				? { text: "Waiting for the worker." }
				: {
						toolCalls: [
							{
								id: "spawn",
								name: "swarm_spawn",
								arguments: {
									goal: "Ship it",
									workers: [{ name: "alpha", kind: "general", brief: "Brief for alpha." }],
								},
							},
						],
					};
		},
	});
	harnesses.push(harness);
	await harness.session.prompt("One worker, please.");
	const answered = (call: ModelCall) =>
		call.speaker.kind === "coordinator" && contextText(call.context).includes("Spawned @alpha");
	await harness.until(
		() => harness.calls.some(answered) && harness.calls.some(({ speaker }) => speaker.kind === "worker"),
		"the coordinator to see the spawn result and the worker to start",
		30_000,
	);
	const coordinator = harness.calls.filter(answered).map((call) => contextText(call.context));
	const worker = harness.calls
		.filter(({ speaker }) => speaker.kind === "worker")
		.map(({ context }) => context.systemPrompt ?? "");
	return { coordinator: coordinator.join("\n"), worker: worker.join("\n") };
}

describe("commands that need the network or system credentials", () => {
	it("are asked for per command in sandbox mode, not by leaving the sandbox", { timeout: 60_000 }, async () => {
		const shown = await shownToModels("sandbox");
		for (const text of [shown.coordinator, shown.worker]) {
			expect(text).toContain(CREDENTIALS);
			expect(text).toContain(ASK_NETWORK);
			expect(text).toContain(ASK_UNSANDBOXED);
			expect(text).not.toContain("full-access mode");
		}
	});

	it("are not mentioned in full-access mode", { timeout: 60_000 }, async () => {
		const shown = await shownToModels("full-access");
		expect(shown.coordinator).not.toContain(CREDENTIALS);
		expect(shown.worker).not.toContain(CREDENTIALS);
		expect(shown.worker.length).toBeGreaterThan(0);
	});
});
