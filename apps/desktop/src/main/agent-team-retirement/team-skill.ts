import { SWARM_SKILL_METADATA_KEY, swarmSkillColorForName } from "@vetta/coding-agent/resources";
import { convertedSkillBaseName, indent, singleLine, truncate, yamlString } from "./converted-skill.js";
import { agentPersona, type LegacyAgentProfile } from "./legacy-agent-profiles.js";
import type { LegacyTeamDefinition, LegacyTeamMember } from "./legacy-agent-team-sources.js";

/** Frontmatter key that marks a skill as this Team's conversion, so a rerun recognizes its own output. */
export const RETIRED_TEAM_SKILL_MARKER = "converted-from-agent-team";

const MAX_DESCRIPTION_LENGTH = 1024;

/** Skill directory name for a Team: `team-` plus the ASCII words of its name, or a digest of its id. */
export function teamSkillBaseName(team: Pick<LegacyTeamDefinition, "id" | "name">): string {
	return convertedSkillBaseName("team", team.name, team.id);
}

/**
 * Renders a Team as a swarm skill (docs/swarm/swarm-skills.md) the coordinator follows: the roles with their
 * personas, each member's brief from the Team (ADR-0109), and the lead's process. The coordinator takes the
 * lead's role; every other member becomes a worker. Only the user starts it with `/`, as every swarm skill.
 */
export function renderTeamSkill(
	name: string,
	team: LegacyTeamDefinition,
	profiles: ReadonlyMap<string, LegacyAgentProfile>,
): string {
	const leader = team.members.find((member) => member.id === team.leaderMemberId) ?? team.members[0];
	const workers = team.members.filter((member) => member !== leader);
	const summary = team.description || `Roles: ${team.members.map((member) => `@${member.handle}`).join(", ")}.`;
	const description = truncate(
		`Run the "${team.name}" team as a swarm. ${summary} Use when the user asks for ${team.name} or for the kind of work this team did.`,
		MAX_DESCRIPTION_LENGTH,
	);
	const lines = [
		"---",
		`name: ${name}`,
		`alias: ${yamlString(team.name)}`,
		`description: ${yamlString(description)}`,
		`${RETIRED_TEAM_SKILL_MARKER}: ${yamlString(team.id)}`,
		"disable-model-invocation: true",
		"metadata:",
		`  ${SWARM_SKILL_METADATA_KEY}: "${swarmSkillColorForName(name)}"`,
		"---",
		"",
		`# ${team.name}`,
		"",
		"This skill was converted from an Agent Team. Agent Team no longer exists, so run the same roles as a swarm: you are the coordinator, and each other role is a worker you start with `swarm_spawn`.",
	];
	if (team.description) lines.push("", team.description);
	lines.push("", "## Roles", "");
	if (leader) {
		lines.push(
			`You take the lead role, @${leader.handle}. Do not spawn a worker for it.`,
			"",
			...renderMember(leader, profiles, true),
		);
	}
	for (const member of workers) lines.push("", ...renderMember(member, profiles, false));
	lines.push(
		"",
		"## How to run it",
		"",
		"1. Restate the user's goal and decide which roles the task needs. Small tasks may need only some of them.",
		"2. Spawn those roles as workers. A worker cannot see this conversation, so each brief must be self-contained: the goal, what this role must deliver, and the role's brief below.",
		"3. Read replies on the board, pass findings between roles, and send rework back to the role that owns it.",
		"4. Land changes only after they are checked, then tell the user what was done and how it was verified.",
	);
	if (leader?.instructions) {
		lines.push("", "## Lead's own instructions", "", leader.instructions);
	}
	return `${lines.join("\n")}\n`;
}

function renderMember(
	member: LegacyTeamMember,
	profiles: ReadonlyMap<string, LegacyAgentProfile>,
	isLeader: boolean,
): string[] {
	const profile = profiles.get(member.profileId);
	const lines = [`### @${member.handle}${profile ? ` (${profile.name})` : ""}${isLeader ? ", lead" : ""}`, ""];
	const responsibility = member.responsibility || profile?.description;
	if (responsibility) lines.push(`- Responsibility: ${singleLine(responsibility)}`);
	if (!isLeader && profile) {
		// Agent profiles were retired with the Team (ADR-0186), so the persona travels inside the brief.
		const persona = agentPersona(profile);
		if (persona) lines.push("- Persona (put it in the brief):", "", indent(persona));
	}
	if (member.instructions && !isLeader) lines.push("- Brief from the team:", "", indent(member.instructions));
	return lines;
}
