import { afterEach, describe, expect, it } from "vitest";
import { CODING_AGENT_SWARM_EXTENSION_ID } from "../../../src/composition/swarm/swarm-session-extension-contract.js";
import type { ConversationScenario, SwarmSessionSettings } from "../../../src/profiles/index.js";
import { createSwarmHarness, SWARM, type SwarmHarness } from "./swarm-harness.js";

const harnesses: SwarmHarness[] = [];
afterEach(async () => {
	for (const harness of harnesses.splice(0)) await harness.dispose();
});

const SWARM_TOOLS = [
	"swarm_spawn",
	"swarm_tasks",
	"swarm_land",
	"swarm_remove",
	"swarm_end",
	"board_post",
	"board_read",
	"swarm_claim",
];

async function firstTurn(scenario: ConversationScenario, swarm: SwarmSessionSettings | undefined) {
	const harness = await createSwarmHarness({ script: () => ({ text: "hi" }), scenario, swarm });
	harnesses.push(harness);
	await harness.session.prompt("Hello.");
	return harness;
}

async function firstModelTools(scenario: ConversationScenario, swarm: SwarmSessionSettings | undefined) {
	return (await firstTurn(scenario, swarm)).calls[0]?.toolNames ?? [];
}

describe("swarm tool visibility", () => {
	it("offers only swarm_spawn to a coordinator before any swarm runs", async () => {
		const tools = await firstModelTools("project", SWARM);
		expect(tools).toContain("swarm_spawn");
		expect(tools.filter((name) => SWARM_TOOLS.includes(name))).toEqual(["swarm_spawn"]);
	});

	it("offers no swarm tool with the experiment off, keeps spawn_agent without dispatch_workflows and publishes no swarm", async () => {
		const harness = await firstTurn("project", undefined);
		const tools = harness.calls[0]?.toolNames ?? [];
		expect(tools.filter((name) => SWARM_TOOLS.includes(name))).toEqual([]);
		expect(tools).toContain("spawn_agent");
		expect(tools).not.toContain("dispatch_workflows");
		expect(harness.views).toEqual([]);
		expect(
			harness.events.some(
				(event) => event.type === "session.extension" && event.extensionId === CODING_AGENT_SWARM_EXTENSION_ID,
			),
		).toBe(false);
	});

	it("offers no swarm tool to the CLI even when settings reach it", async () => {
		const tools = await firstModelTools("cli", SWARM);
		expect(tools.filter((name) => SWARM_TOOLS.includes(name))).toEqual([]);
	});

	it(
		"gives readonly workers no write tool and general workers without a copy swarm_claim",
		{ timeout: 30_000 },
		async () => {
			let spawned = false;
			const harness = await createSwarmHarness({
				withoutHost: true,
				script: (call) => {
					if (call.speaker.kind === "worker") return { text: "done" };
					if (spawned) return { text: "ok" };
					spawned = true;
					return {
						toolCalls: [
							{
								id: "spawn",
								name: "swarm_spawn",
								arguments: {
									goal: "Ship it",
									workers: [
										{ name: "reader", kind: "readonly", brief: "Read." },
										{ name: "writer", kind: "general", brief: "Write." },
									],
								},
							},
						],
					};
				},
			});
			harnesses.push(harness);
			await harness.session.prompt("Go.");
			await harness.until(
				() =>
					new Set(harness.calls.flatMap(({ speaker }) => (speaker.kind === "worker" ? [speaker.name] : [])))
						.size === 2,
				"both workers to run",
			);
			const toolsOf = (name: string) =>
				harness.calls.find(({ speaker }) => speaker.kind === "worker" && speaker.name === name)?.toolNames ?? [];
			expect(toolsOf("reader")).toContain("read");
			expect(toolsOf("reader")).toContain("board_post");
			// Its commands stay, limited to read-only ones (swarm-worker-permissions.test.ts).
			expect(toolsOf("reader")).toContain("bash");
			for (const hidden of ["write", "edit", "swarm_claim", "swarm_spawn"]) {
				expect(toolsOf("reader")).not.toContain(hidden);
			}
			expect(toolsOf("writer")).toEqual(
				expect.arrayContaining(["write", "board_post", "board_read", "swarm_claim"]),
			);
			expect(toolsOf("writer")).not.toContain("swarm_spawn");
		},
	);
});
