import { describe, expect, it } from "vitest";
import { agentTargetKey, filterTargetOptions, parseAgentTargetKey, parseNewSessionTarget } from "./target";

describe("new-session targets", () => {
	it("selects an agent from the URL and treats anything else as a plain conversation", () => {
		expect(parseNewSessionTarget(agentTargetKey("agent-1"))).toBe("agent:agent-1");
		expect(parseNewSessionTarget(undefined)).toBeNull();
		expect(parseNewSessionTarget("conversation")).toBeNull();
		// 旧的团队深链在团队退役后落回普通对话。
		expect(parseNewSessionTarget("team:dev-team")).toBeNull();
		expect(parseNewSessionTarget("agent:")).toBeNull();
	});

	it("reads the profile id back from an agent key", () => {
		expect(parseAgentTargetKey(agentTargetKey("agent-1"))).toBe("agent-1");
		expect(parseAgentTargetKey("team:team-1")).toBeNull();
	});

	it("filters target options by title and subtitle", () => {
		const options = [
			{ targetKey: agentTargetKey("a"), title: "Research", subtitle: "Finds evidence", selected: false },
			{ targetKey: agentTargetKey("b"), title: "Build", selected: false },
		] as const;
		expect(filterTargetOptions(options, "EVIDENCE")).toHaveLength(1);
		expect(filterTargetOptions(options, "build")[0]?.title).toBe("Build");
	});
});
