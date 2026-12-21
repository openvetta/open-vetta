import { beforeEach, describe, expect, it, vi } from "vitest";

const steps: string[] = [];
const listProfiles = vi.fn(async () => {
	steps.push("import profiles");
	return [];
});
const retireAgentTeams = vi.fn(async () => {
	steps.push("retire");
	return undefined;
});

vi.mock("@vetta/action-rpc", () => ({ getVettaHomePath: () => "/home/.vetta" }));
vi.mock("../agent-profiles/agent-profile-store.js", () => ({ agentProfileStore: { list: listProfiles } }));
vi.mock("../agent-profiles/plugin-agent-preset-sync.js", () => ({
	initPluginAgentPresetSync: () => steps.push("load plugin agents"),
}));
vi.mock("../i18n/index.js", () => ({ getAppLanguage: () => "zh" }));
vi.mock("../logger.js", () => ({ getAppLogger: () => ({ info: vi.fn(), warn: vi.fn(), error: vi.fn() }) }));
vi.mock("./agent-team-retirement.js", () => ({ retireAgentTeams }));

async function loadStartup() {
	vi.resetModules();
	return import("./agent-team-retirement-startup.js");
}

beforeEach(() => {
	steps.length = 0;
	listProfiles.mockClear();
	retireAgentTeams.mockClear();
});

describe("whenAgentTeamsRetired", () => {
	it("imports the profile library before the team data it is read from is archived, once per process", async () => {
		const { whenAgentTeamsRetired } = await loadStartup();

		await Promise.all([whenAgentTeamsRetired(), whenAgentTeamsRetired()]);

		expect(steps).toEqual(["load plugin agents", "import profiles", "retire"]);
		expect(retireAgentTeams).toHaveBeenCalledWith(
			expect.objectContaining({ vettaHome: "/home/.vetta", language: "zh" }),
		);
	});

	it("leaves the team data in place when the profile import fails, so the next launch retries", async () => {
		listProfiles.mockRejectedValueOnce(new Error("index.json unreadable"));
		const { whenAgentTeamsRetired } = await loadStartup();

		await expect(whenAgentTeamsRetired()).resolves.toBeUndefined();

		expect(retireAgentTeams).not.toHaveBeenCalled();
	});
});
