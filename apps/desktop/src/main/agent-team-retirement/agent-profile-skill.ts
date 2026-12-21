import { convertedSkillBaseName, singleLine, truncate, yamlString } from "./converted-skill.js";
import { agentPersona, type LegacyAgentProfile } from "./legacy-agent-profiles.js";

/** Frontmatter key that marks a skill as this profile's conversion, so a rerun recognizes its own output. */
export const RETIRED_AGENT_PROFILE_SKILL_MARKER = "converted-from-agent-profile";

const MAX_DESCRIPTION_LENGTH = 1024;

export function agentProfileSkillBaseName(profile: Pick<LegacyAgentProfile, "id" | "name">): string {
	return convertedSkillBaseName("agent", profile.name, profile.id);
}

/**
 * Renders a user's agent profile as a skill: what it was for, the persona to take on, and the skills and MCP
 * servers it was limited to, written as guidance because a skill cannot restrict capabilities.
 */
export function renderAgentProfileSkill(name: string, profile: LegacyAgentProfile): string {
	const summary = profile.description ? ` ${singleLine(profile.description)}` : "";
	const description = truncate(
		`Work as "${profile.name}".${summary} Use when the user asks for ${profile.name}${profile.mentionHandle ? ` (@${profile.mentionHandle})` : ""} or for the kind of work it did.`,
		MAX_DESCRIPTION_LENGTH,
	);
	const lines = [
		"---",
		`name: ${name}`,
		`alias: ${yamlString(profile.name)}`,
		`description: ${yamlString(description)}`,
		`${RETIRED_AGENT_PROFILE_SKILL_MARKER}: ${yamlString(profile.id)}`,
		"---",
		"",
		`# ${profile.name}`,
		"",
		"This skill was converted from an agent profile. Agent profiles no longer exist, so while this skill is in use, take on the persona below. When you hand this kind of work to a swarm worker, put the persona in its brief.",
	];
	if (profile.description) lines.push("", profile.description);
	const persona = agentPersona(profile);
	if (persona) lines.push("", "## Persona", "", persona);
	const abilities = profile.abilities;
	if (abilities) {
		lines.push(
			"",
			"## Capabilities it was limited to",
			"",
			"The profile only let the agent use the capabilities below. Prefer them for this work.",
			"",
		);
		if (abilities.skills.length > 0) {
			lines.push(`- Skills: ${abilities.skills.map((skill) => `\`/skill:${skill}\``).join(", ")}`);
		}
		if (abilities.mcpServers.length > 0) {
			lines.push(`- MCP servers: ${abilities.mcpServers.map((server) => `\`${server}\``).join(", ")}`);
		}
		if (abilities.plugins.length > 0) {
			lines.push(`- Plugins: ${abilities.plugins.map((plugin) => `\`${plugin}\``).join(", ")}`);
		}
	}
	return `${lines.join("\n")}\n`;
}
