import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { agentProfileRetirementPaths } from "./agent-profile-retirement.js";
import { writeAgentProfileRetirementReport } from "./agent-profile-retirement-report.js";
import { writeAgentTeamRetirementReport } from "./agent-team-retirement-report.js";
import { agentTeamRetirementPaths } from "./legacy-agent-team-sources.js";
import { type RetiredSkill, registerRetiredSkills } from "./retired-skill-registration.js";

const roots: string[] = [];

afterEach(async () => {
	await Promise.all(roots.splice(0).map((root) => rm(root, { recursive: true, force: true })));
});

function skillFile(name: string, alias: string, marker: string | undefined): string {
	return [
		"---",
		`name: ${name}`,
		`alias: "${alias}"`,
		`description: "Work as ${alias}."`,
		...(marker ? [`${marker}: "source-id"`] : []),
		"---",
		"",
		`# ${alias}`,
		"",
	].join("\n");
}

async function retiredHome(): Promise<string> {
	const root = await mkdtemp(join(tmpdir(), "vetta-retired-skills-"));
	roots.push(root);
	const vettaHome = join(root, ".vetta");
	const skillsRoot = join(vettaHome, "skills");
	const skills = {
		"agent-reviewer": skillFile("agent-reviewer", "Reviewer", "converted-from-agent-profile"),
		"team-dev": skillFile("team-dev", "Dev Team", "converted-from-agent-team"),
		// Listed in a report, but the user has since replaced it with a skill of their own.
		"agent-writer": skillFile("agent-writer", "Writer", undefined),
	};
	for (const [name, content] of Object.entries(skills)) {
		await mkdir(join(skillsRoot, name), { recursive: true });
		await writeFile(join(skillsRoot, name, "SKILL.md"), content);
	}
	const profiles = agentProfileRetirementPaths(vettaHome).archiveRoot;
	await writeAgentProfileRetirementReport(profiles, {
		schemaVersion: 1,
		completedAt: 1,
		convertedProfiles: 2,
		skills: ["agent-reviewer", "agent-writer"],
		rewrittenTasks: 0,
		archivePath: profiles,
		noticePending: false,
	});
	const teams = agentTeamRetirementPaths(vettaHome).archiveRoot;
	await writeAgentTeamRetirementReport(teams, {
		schemaVersion: 1,
		completedAt: 1,
		convertedTeams: 2,
		convertedConversations: 0,
		// The user deleted team-ops after it was converted.
		skills: ["team-dev", "team-ops"],
		archivePath: teams,
		noticePending: false,
	});
	return vettaHome;
}

/** Stands in for the skills manifest: registering a name twice keeps the first entry. */
function manifest() {
	const entries = new Map<string, RetiredSkill>();
	const register = (skill: RetiredSkill): boolean => {
		if (entries.has(skill.name)) return false;
		entries.set(skill.name, skill);
		return true;
	};
	return { entries, register };
}

describe("registerRetiredSkills", () => {
	it("registers the skills both retirements converted, with their display name and description", async () => {
		const vettaHome = await retiredHome();
		const { entries, register } = manifest();

		await expect(registerRetiredSkills(vettaHome, register)).resolves.toEqual(["agent-reviewer", "team-dev"]);

		expect([...entries.values()]).toEqual([
			{ name: "agent-reviewer", alias: "Reviewer", description: "Work as Reviewer." },
			{ name: "team-dev", alias: "Dev Team", description: "Work as Dev Team." },
		]);
	});

	it("changes nothing on later launches", async () => {
		const vettaHome = await retiredHome();
		const { entries, register } = manifest();
		await registerRetiredSkills(vettaHome, register);
		const first = [...entries.values()];

		await expect(registerRetiredSkills(vettaHome, register)).resolves.toEqual([]);

		expect([...entries.values()]).toEqual(first);
	});

	it("registers nothing on an install that never retired anything", async () => {
		const root = await mkdtemp(join(tmpdir(), "vetta-retired-skills-empty-"));
		roots.push(root);
		const { entries, register } = manifest();

		await expect(registerRetiredSkills(join(root, ".vetta"), register)).resolves.toEqual([]);

		expect(entries.size).toBe(0);
	});
});
