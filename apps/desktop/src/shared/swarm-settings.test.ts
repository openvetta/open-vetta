import { describe, expect, it } from "vitest";
import { DEFAULT_SWARM_SETTINGS, normalizeSwarmSettings } from "./swarm-settings";

describe("swarm settings: the default worker model", () => {
	it("follows the coordinator when nothing is stored", () => {
		expect(DEFAULT_SWARM_SETTINGS.workerDefaultModel).toBeNull();
		expect(normalizeSwarmSettings(undefined).workerDefaultModel).toBeNull();
		expect(normalizeSwarmSettings({}).workerDefaultModel).toBeNull();
	});

	it("keeps a provider/id key, trimmed, including ids that contain a slash", () => {
		expect(normalizeSwarmSettings({ workerDefaultModel: " openai/gpt-5 " }).workerDefaultModel).toBe("openai/gpt-5");
		expect(normalizeSwarmSettings({ workerDefaultModel: "openrouter/anthropic/claude" }).workerDefaultModel).toBe(
			"openrouter/anthropic/claude",
		);
	});

	it("falls back to following the coordinator for anything that is not a provider/id key", () => {
		for (const stored of [null, 42, true, ["a/b"], "", "   ", "gpt-5", "/gpt-5", "openai/", "a/".padEnd(600, "x")]) {
			expect(normalizeSwarmSettings({ workerDefaultModel: stored }).workerDefaultModel).toBeNull();
		}
	});

	it("leaves the other settings as they were", () => {
		const settings = normalizeSwarmSettings({ maxActiveWorkers: 3, workerDefaultModel: "openai/gpt-5" });
		expect(settings.maxActiveWorkers).toBe(3);
		expect(settings.maxWorkersPerSwarm).toBe(DEFAULT_SWARM_SETTINGS.maxWorkersPerSwarm);
	});
});
