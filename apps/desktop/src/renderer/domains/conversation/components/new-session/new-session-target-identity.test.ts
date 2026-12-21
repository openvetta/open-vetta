import { describe, expect, it } from "vitest";
import type { AgentProfile } from "@/shared/agent-profiles";
import { resolveNewSessionTargetIdentity } from "./new-session-target-identity";
import { agentTargetKey } from "./target";

function profile(id: string, name: string, description: string): AgentProfile {
	return {
		id,
		revision: 1,
		name,
		description,
		mentionHandle: id,
		blueprintId: "plugin:preset-agent:researcher",
		abilities: { selectionMode: "all", skills: [], mcpServers: [], plugins: [] },
		createdAt: 0,
		updatedAt: 0,
	};
}

describe("resolveNewSessionTargetIdentity", () => {
	const agent = profile("researcher", "Researcher", "Finds evidence");
	const profiles = [agent, profile("auditor", "Auditor", "  ")];

	it("keeps the greeting when nothing is selected", () => {
		expect(resolveNewSessionTargetIdentity(profiles, null)).toBeNull();
	});

	it("keeps the greeting until the catalog arrives", () => {
		expect(resolveNewSessionTargetIdentity(undefined, agentTargetKey(agent.id))).toBeNull();
	});

	it("describes a single agent with its own name, description and avatar", () => {
		const identity = resolveNewSessionTargetIdentity(profiles, agentTargetKey(agent.id));

		expect(identity?.title).toBe("Researcher");
		expect(identity?.subtitle).toBe("Finds evidence");
		expect(identity?.avatars).toHaveLength(1);
		expect(identity?.avatars[0]?.avatar).toBeTruthy();
	});

	it("keeps the greeting when the selected agent no longer exists", () => {
		expect(resolveNewSessionTargetIdentity(profiles, agentTargetKey("removed"))).toBeNull();
	});

	it("changes its replay key with the selected agent", () => {
		const first = resolveNewSessionTargetIdentity(profiles, agentTargetKey("researcher"));
		const second = resolveNewSessionTargetIdentity(profiles, agentTargetKey("auditor"));

		expect(first?.key).not.toBe(second?.key);
		expect(second?.subtitle).toBe("");
	});
});
