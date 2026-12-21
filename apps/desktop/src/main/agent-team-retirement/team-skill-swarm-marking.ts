import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { atomicWriteFileAsync, atomicWriteJSONAsync } from "@vetta/toolkit/atomic-write";
import { type ParsedSkillFile, parseSkillFile, renderUpdatedSwarmSkill } from "../skills/swarm-skill-document.js";
import { readAgentTeamRetirementReport } from "./agent-team-retirement-report.js";
import { agentTeamRetirementPaths, isMissing, pathExists } from "./legacy-agent-team-sources.js";
import { RETIRED_TEAM_SKILL_MARKER } from "./team-skill.js";

/** Kept next to the retirement report; once it exists the marking never runs again. */
const MARKED_FILE = "swarm-skills.json";

/**
 * Gives the Team skills an earlier build converted the swarm marker and `disable-model-invocation: true`
 * (docs/swarm/swarm-skills.md), once.
 *
 * Only the skills the retirement report lists are candidates, and only while their file still carries the
 * Team marker: a user skill that merely starts with `team-` is never touched, a skill the user deleted is not
 * brought back, and one that already has a swarm marker keeps it. The body stays as it is. The record written
 * at the end keeps a skill the user later turns back into a regular skill from being marked again.
 *
 * Returns the names of the skills it marked.
 */
export async function markRetiredTeamSkillsAsSwarm(vettaHome: string): Promise<readonly string[]> {
	const paths = agentTeamRetirementPaths(vettaHome);
	const record = join(paths.archiveRoot, MARKED_FILE);
	if (await pathExists(record)) return [];
	const report = await readAgentTeamRetirementReport(paths.archiveRoot);
	if (!report) return [];
	const marked: string[] = [];
	for (const name of report.skills) {
		const file = join(paths.skillsRoot, name, "SKILL.md");
		const skill = await readRetiredTeamSkill(file, name);
		if (!skill || skill.swarmColor !== undefined) continue;
		await atomicWriteFileAsync(file, renderUpdatedSwarmSkill(skill, {}));
		marked.push(name);
	}
	await atomicWriteJSONAsync(record, { schemaVersion: 1, markedAt: Date.now(), marked });
	return marked;
}

async function readRetiredTeamSkill(file: string, name: string): Promise<ParsedSkillFile | undefined> {
	let content: string;
	try {
		content = await readFile(file, "utf8");
	} catch (error) {
		if (isMissing(error)) return undefined;
		throw error;
	}
	try {
		const skill = parseSkillFile(content, name);
		return typeof skill.frontmatter[RETIRED_TEAM_SKILL_MARKER] === "string" ? skill : undefined;
	} catch {
		// The user rewrote it into something that no longer parses; it is theirs now.
		return undefined;
	}
}
