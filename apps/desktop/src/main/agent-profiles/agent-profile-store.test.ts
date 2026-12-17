import type { AgentProfile, AgentTeamDocument } from "@vetta/agent-team";
import { describe, expect, it, vi } from "vitest";
import { AgentProfileStore } from "./agent-profile-store.js";

vi.mock("../logger.js", () => ({
	getAppLogger: () => ({ info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() }),
}));

function createProfile(overrides: Partial<AgentProfile> = {}): AgentProfile {
	return {
		id: "agent-1",
		revision: 1,
		name: "Reviewer",
		description: "reviews code",
		mentionHandle: "reviewer",
		blueprintId: "blueprint-1",
		systemPrompt: "You review code.",
		abilities: { selectionMode: "custom", skills: ["review"], mcpServers: ["docs"], plugins: [] },
		scope: { kind: "library" },
		createdAt: 0,
		updatedAt: 0,
		...overrides,
	};
}

/** The profile store over a fixed configuration document, as the app reads it from disk. */
function profilesOf(agents: readonly AgentProfile[]): AgentProfileStore {
	const document = { schemaVersion: 1, revision: 1, agents, teams: [] } as AgentTeamDocument;
	return new AgentProfileStore({
		read: async () => document,
		mutate: () => Promise.reject(new Error("read-only fixture")),
	});
}

describe("agent profile resolution", () => {
	it("turns a custom ability selection into a configuration override and a prompt addon", async () => {
		const resolved = await profilesOf([createProfile()]).resolve("agent-1");
		expect(resolved?.profile.id).toBe("agent-1");
		expect(resolved?.systemPrompt).toBe("You review code.");
		expect(resolved?.agentConfiguration).toEqual({
			template: null,
			overrides: { skills: ["review"], mcpServers: ["docs"], plugins: [] },
		});
	});

	it("leaves the override empty for `all`, so capabilities installed later stay inherited", async () => {
		const resolved = await profilesOf([
			createProfile({ abilities: { selectionMode: "all", skills: [], mcpServers: [], plugins: [] } }),
		]).resolve("agent-1");
		expect(resolved?.agentConfiguration.overrides).toEqual({});
	});

	it("resolves nothing when the profile is gone", async () => {
		expect(await profilesOf([createProfile()]).resolve("deleted")).toBeUndefined();
	});

	it("resolves nothing when neither the profile nor an available blueprint has a prompt", async () => {
		const orphan = createProfile({ systemPrompt: undefined, blueprintId: "uninstalled-provider" });
		expect(await profilesOf([orphan]).resolve("agent-1")).toBeUndefined();
	});
});
