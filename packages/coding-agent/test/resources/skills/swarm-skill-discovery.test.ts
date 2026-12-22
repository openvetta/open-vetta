import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createNodeResourceAccess } from "@vetta/runtime-node/host";
import { afterEach, describe, expect, it } from "vitest";
import { expandPromptResourceCommand } from "../../../src/resources/prompt-resources/index.js";
import {
	formatSkillsForPrompt,
	loadSkillsFromDir,
	type Skill,
	swarmSkillColorForName,
} from "../../../src/resources/skills/index.js";
import { createCodingAgentInvokeSkillFeature } from "../../../src/resources/skills/invoke-skill-feature.js";
import type { CodingAgentPromptResourceSource } from "../../../src/runtime-contracts/prompt-runtime.js";

const resourceAccess = createNodeResourceAccess();
const roots: string[] = [];

afterEach(() => {
	for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

function writeSkills(skills: Record<string, string>): string {
	const root = mkdtempSync(join(tmpdir(), "vetta-swarm-skill-"));
	roots.push(root);
	for (const [name, frontmatter] of Object.entries(skills)) {
		mkdirSync(join(root, name));
		writeFileSync(
			join(root, name, "SKILL.md"),
			`---\nname: ${name}\ndescription: ${name} playbook\n${frontmatter}---\n\nRun the ${name} playbook.\n`,
		);
	}
	return root;
}

async function load(skills: Record<string, string>): Promise<Map<string, Skill>> {
	const { skills: loaded } = await loadSkillsFromDir({ resourceAccess, dir: writeSkills(skills), source: "user" });
	return new Map(loaded.map((skill) => [skill.name, skill]));
}

function invokeFeature(skills: readonly Skill[]) {
	const resourceSource: CodingAgentPromptResourceSource = {
		refreshContextResourcesIfChanged: async () => false,
		refreshSkillsIfChanged: async () => false,
		getSkills: () => ({ skills: [...skills], diagnostics: [] }),
		getAgentsFiles: () => ({ agentsFiles: [] }),
		getSystemPrompt: () => undefined,
		getAppendSystemPrompt: () => [],
		setRuntimeSkillPaths: async () => {},
	};
	return createCodingAgentInvokeSkillFeature({ resourceSource });
}

describe("swarm skill discovery", () => {
	it("keeps swarm skills out of the model's reach while / still expands them", async () => {
		const skills = await load({
			"parallel-research": 'metadata:\n  vetta-swarm: "5"\n',
			review: "",
		});
		const all = [...skills.values()];

		expect(formatSkillsForPrompt(all)).toContain("<name>review</name>");
		expect(formatSkillsForPrompt(all)).not.toContain("parallel-research");

		const invoke = invokeFeature(all).tool;
		const result = await invoke.execute({
			sessionId: "session-1",
			turnId: "turn-1",
			toolCallId: "call-1",
			input: { description: "Load the playbook", name: "parallel-research" },
			signal: new AbortController().signal,
		});
		expect(result.content[0]).toEqual({
			type: "text",
			text: 'Error: Skill "parallel-research" not found. Available skills: review',
		});

		const expanded = expandPromptResourceCommand("/skill:parallel-research survey caching", {
			resourceLoader: { getSkills: () => ({ skills: all, diagnostics: [] }) },
		});
		expect(expanded.skillInjection).toContain("Run the parallel-research playbook.");
	});

	it("forces disable-model-invocation even when the file says false", async () => {
		const skills = await load({
			"explicit-false": 'disable-model-invocation: false\nmetadata:\n  vetta-swarm: "2"\n',
		});

		expect(skills.get("explicit-false")).toMatchObject({ swarm: { color: 2 }, disableModelInvocation: true });
	});

	it("falls back to a color derived from the name when the value is missing or out of range", async () => {
		const skills = await load({
			"no-value": "metadata:\n  vetta-swarm:\n",
			"out-of-range": 'metadata:\n  vetta-swarm: "16"\n',
			"not-a-number": 'metadata:\n  vetta-swarm: "gold"\n',
			"last-color": 'metadata:\n  vetta-swarm: "15"\n',
		});

		expect({
			noValue: skills.get("no-value")?.swarm,
			outOfRange: skills.get("out-of-range")?.swarm,
			notANumber: skills.get("not-a-number")?.swarm,
			lastColor: skills.get("last-color")?.swarm,
		}).toEqual({
			noValue: { color: swarmSkillColorForName("no-value") },
			outOfRange: { color: swarmSkillColorForName("out-of-range") },
			notANumber: { color: swarmSkillColorForName("not-a-number") },
			lastColor: { color: 15 },
		});
	});

	it("derives the same in-palette color for the same name every time", () => {
		const names = ["team-alpha", "parallel-research", "a", "蜂巢"];
		const first = names.map(swarmSkillColorForName);

		expect(names.map(swarmSkillColorForName)).toEqual(first);
		expect(first.every((color) => Number.isInteger(color) && color >= 0 && color < 16)).toBe(true);
	});

	it("leaves ordinary skills unmarked", async () => {
		const skills = await load({ plain: "metadata:\n  author: me\n" });

		expect(skills.get("plain")).toMatchObject({ disableModelInvocation: false });
		expect(skills.get("plain")?.swarm).toBeUndefined();
	});
});
