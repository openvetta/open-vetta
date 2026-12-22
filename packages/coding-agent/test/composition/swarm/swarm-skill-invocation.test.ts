import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { assistantTurns, contextText, createSwarmHarness, type SwarmHarness } from "./swarm-harness.js";

const harnesses: SwarmHarness[] = [];
afterEach(async () => {
	for (const harness of harnesses.splice(0)) await harness.dispose();
});

async function writeSwarmSkill(harness: SwarmHarness): Promise<void> {
	const dir = join(harness.root, "agent", "skills", "relay");
	await mkdir(dir, { recursive: true });
	await writeFile(
		join(dir, "SKILL.md"),
		'---\nname: relay\ndescription: Relay work\nmetadata:\n  vetta-swarm: "1"\n---\n\nRELAY-PLAYBOOK\n',
	);
}

describe("invoking a swarm skill from the input", () => {
	it(
		"gives the queen the playbook of the skill the user picked, but not a worker briefed with its name",
		{
			timeout: 30_000,
		},
		async () => {
			const harness = await createSwarmHarness({
				withSkills: true,
				script: ({ speaker, context }) =>
					speaker.kind === "coordinator" && assistantTurns(context) === 0
						? {
								toolCalls: [
									{
										id: "spawn",
										name: "swarm_spawn",
										arguments: {
											goal: "Relay",
											workers: [{ name: "alpha", kind: "readonly", brief: "@skill:relay do your part" }],
										},
									},
								],
							}
						: { text: "Done." },
			});
			harnesses.push(harness);
			await writeSwarmSkill(harness);

			await harness.session.prompt("@skill:relay compare the two frameworks");
			await harness.until(() => harness.calls.some(({ speaker }) => speaker.kind === "worker"), "alpha to run");

			const first = harness.calls[0];
			expect(first?.speaker.kind).toBe("coordinator");
			expect(first && contextText(first.context)).toContain("RELAY-PLAYBOOK");
			const alpha = harness.calls.find(({ speaker }) => speaker.kind === "worker");
			expect(alpha && contextText(alpha.context)).toContain("@skill:relay do your part");
			expect(alpha && contextText(alpha.context)).not.toContain("RELAY-PLAYBOOK");
		},
	);
});
