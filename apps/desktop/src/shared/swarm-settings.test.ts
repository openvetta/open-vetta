import { describe, expect, it } from "vitest";
import {
	DEFAULT_SWARM_SETTINGS,
	dangerousFlagProblem,
	normalizeSwarmSettings,
	sandboxReadOnlyPathProblem,
} from "./swarm-settings";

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

describe("swarm settings: the lists", () => {
	const numbered = (count: number, prefix: string) => Array.from({ length: count }, (_, i) => `${prefix}${i}`);

	it("says why an entry cannot join a list", () => {
		expect(dangerousFlagProblem("--force", ["--yolo"])).toBeNull();
		expect(dangerousFlagProblem("--a b", [])).toBe("invalid");
		expect(dangerousFlagProblem("-".repeat(129), [])).toBe("invalid");
		expect(dangerousFlagProblem("--yolo", ["--yolo"])).toBe("duplicate");
		expect(dangerousFlagProblem("--force", numbered(64, "--f"))).toBe("full");

		for (const path of ["/opt/tool", "~/.config/tool", "~", "C:\\tool"])
			expect(sandboxReadOnlyPathProblem(path, [])).toBeNull();
		expect(sandboxReadOnlyPathProblem("", [])).toBe("invalid");
		expect(sandboxReadOnlyPathProblem("config/tool", [])).toBe("invalid");
		expect(sandboxReadOnlyPathProblem("/opt/tool", ["/opt/tool"])).toBe("duplicate");
		expect(sandboxReadOnlyPathProblem("/opt/tool", numbered(32, "/p"))).toBe("full");
	});

	it("drops stored entries that cannot join and stops at the limit, built-in flags first", () => {
		const settings = normalizeSwarmSettings({
			dangerousCommandFlags: [" --force ", "--force", "--yolo", "a b", 1, ...numbered(80, "--f")],
			sandboxReadOnlyPaths: ["relative", " /opt/tool ", "/opt/tool", ...numbered(40, "/p")],
		});
		expect(settings.dangerousCommandFlags.slice(0, 4)).toEqual([
			"--dangerously-skip-permissions",
			"--yolo",
			"--force",
			"--f0",
		]);
		expect(settings.dangerousCommandFlags).toHaveLength(64);
		expect(settings.sandboxReadOnlyPaths.slice(0, 2)).toEqual(["/opt/tool", "/p0"]);
		expect(settings.sandboxReadOnlyPaths).toHaveLength(32);
	});
});
