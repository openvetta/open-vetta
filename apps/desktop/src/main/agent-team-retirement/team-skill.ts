import { createHash } from "node:crypto";
import type { LegacyAgentProfile, LegacyTeamDefinition, LegacyTeamMember } from "./legacy-agent-team-sources.js";

/** Frontmatter key that marks a skill as this Team's conversion, so a rerun recognizes its own output. */
export const RETIRED_TEAM_SKILL_MARKER = "converted-from-agent-team";

const MAX_SKILL_NAME_LENGTH = 64;
const MAX_DESCRIPTION_LENGTH = 1024;

/**
 * Skill directory name for a Team: lowercase ASCII words of the Team name prefixed with `team-`, or a digest
 * of the id when the name has no ASCII words (Chinese names, emoji). The display name survives as `alias`.
 */
export function teamSkillBaseName(team: Pick<LegacyTeamDefinition, "id" | "name">): string {
	const words = (
		team.name
			.normalize("NFKD")
			.toLowerCase()
			.match(/[a-z0-9]+/g) ?? []
	).filter((word) => word !== "team");
	const slug = words
		.join("-")
		.slice(0, MAX_SKILL_NAME_LENGTH - "team--99".length)
		.replace(/-+$/u, "");
	if (slug) return `team-${slug}`;
	return `team-${createHash("sha256").update(team.id, "utf8").digest("hex").slice(0, 8)}`;
}

/** The n-th candidate name; the first is the base name, later ones avoid a skill the user already has. */
export function teamSkillCandidateName(baseName: string, attempt: number): string {
	return attempt === 0 ? baseName : `${baseName}-${attempt + 1}`;
}

/**
 * Renders a Team as a skill the coordinator of a swarm can follow: the roles with their agent profiles, each
 * member's brief from the Team (ADR-0109), and the lead's process. The coordinator takes the lead's role;
 * every other member becomes a worker.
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
	if (!isLeader) {
		if (profile?.scope === "library") {
			lines.push(`- Agent profile: pass \`agentProfile: "${profile.id}"\` when you spawn this worker.`);
		} else if (profile) {
			// Team-only copies were archived with the Team, so the persona travels inside the brief instead.
			lines.push("- Agent profile: none saved; put this persona in the brief.");
			if (profile.systemPrompt) lines.push("- Persona:", "", indent(profile.systemPrompt));
		}
	}
	if (member.instructions && !isLeader) lines.push("- Brief from the team:", "", indent(member.instructions));
	return lines;
}

function indent(text: string): string {
	return text
		.trim()
		.split("\n")
		.map((line) => (line.length > 0 ? `  ${line}` : ""))
		.join("\n");
}

function singleLine(text: string): string {
	return text.replace(/\s+/gu, " ").trim();
}

function truncate(text: string, maximum: number): string {
	const flat = singleLine(text);
	return flat.length <= maximum ? flat : `${flat.slice(0, maximum - 1)}…`;
}

function yamlString(value: string): string {
	return JSON.stringify(singleLine(value));
}
