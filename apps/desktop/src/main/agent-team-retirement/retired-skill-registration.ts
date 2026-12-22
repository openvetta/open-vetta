import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { parseSkillFile } from "../skills/swarm-skill-document.js";
import { agentProfileRetirementPaths } from "./agent-profile-retirement.js";
import { readAgentProfileRetirementReport } from "./agent-profile-retirement-report.js";
import { RETIRED_AGENT_PROFILE_SKILL_MARKER } from "./agent-profile-skill.js";
import { readAgentTeamRetirementReport } from "./agent-team-retirement-report.js";
import { agentTeamRetirementPaths, isMissing } from "./legacy-agent-team-sources.js";
import { RETIRED_TEAM_SKILL_MARKER } from "./team-skill.js";

export interface RetiredSkill {
	readonly name: string;
	readonly description: string;
	readonly alias?: string;
}

/**
 * Hands every skill the profile and Team retirements wrote to `register`, which records it in the skills
 * manifest so the abilities page lists it like any skill the user made. Only skills the reports name and whose
 * file still carries the conversion marker count; a deleted one is skipped. Registering an already registered
 * skill is a no-op, so this runs on every launch. Returns the names `register` newly recorded.
 */
export async function registerRetiredSkills(
	vettaHome: string,
	register: (skill: RetiredSkill) => boolean,
): Promise<readonly string[]> {
	const profiles = agentProfileRetirementPaths(vettaHome);
	const teams = agentTeamRetirementPaths(vettaHome);
	const sources = [
		{
			marker: RETIRED_AGENT_PROFILE_SKILL_MARKER,
			report: await readAgentProfileRetirementReport(profiles.archiveRoot),
		},
		{ marker: RETIRED_TEAM_SKILL_MARKER, report: await readAgentTeamRetirementReport(teams.archiveRoot) },
	];
	const registered: string[] = [];
	for (const { marker, report } of sources) {
		for (const name of report?.skills ?? []) {
			const skill = await readRetiredSkill(join(teams.skillsRoot, name, "SKILL.md"), name, marker);
			if (skill && register(skill)) registered.push(name);
		}
	}
	return registered;
}

async function readRetiredSkill(file: string, name: string, marker: string): Promise<RetiredSkill | undefined> {
	let content: string;
	try {
		content = await readFile(file, "utf8");
	} catch (error) {
		if (isMissing(error)) return undefined;
		throw error;
	}
	try {
		const { frontmatter, description } = parseSkillFile(content, name);
		if (typeof frontmatter[marker] !== "string") return undefined;
		const alias = typeof frontmatter.alias === "string" ? frontmatter.alias : undefined;
		return { name, description, ...(alias ? { alias } : {}) };
	} catch {
		return undefined;
	}
}
