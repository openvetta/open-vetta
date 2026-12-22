import { SKILL_SELECTION_GUIDANCE } from "./usage-guidance.js";

/** Minimal skill data required by the model-visible index. */
export interface ModelVisibleSkill {
	readonly name: string;
	readonly description: string;
	readonly disableModelInvocation: boolean;
}

export interface FormatSkillsForPromptOptions {
	/**
	 * The `invoke_skill` description sent in the same request already carries the selection rules
	 * (INVOKE_SKILL_TOOL_DESCRIPTION); omit them here so they are not sent twice. Default false.
	 */
	readonly selectionGuidanceInToolDescription?: boolean;
}

/** Format model-visible skills using the Agent Skills XML convention. */
export function formatSkillsForPrompt(
	skills: readonly ModelVisibleSkill[],
	options: FormatSkillsForPromptOptions = {},
): string {
	const visibleSkills = skills.filter((skill) => !skill.disableModelInvocation);
	if (visibleSkills.length === 0) return "";
	const selectionGuidance = options.selectionGuidanceInToolDescription
		? []
		: [
				SKILL_SELECTION_GUIDANCE,
				"NEVER use bash commands like find, locate, or mdfind to search for skill files. Always use the invoke_skill tool.",
			];
	const lines = [
		"\n\n# Skills",
		"",
		...selectionGuidance,
		"A user message may reference a skill as `@skill:name`: invoke that skill. If the message comes with that skill's `<skill name=…>` block, it is already loaded: follow it without invoking it. Otherwise, if no listed skill has that name, say so in one sentence, then continue with the closest fitting skill or with regular tools.",
		"",
		"<available_skills>",
	];
	for (const skill of visibleSkills) {
		lines.push("  <skill>");
		lines.push(`    <name>${escapeXml(skill.name)}</name>`);
		lines.push(`    <description>${escapeXml(skill.description)}</description>`);
		lines.push("  </skill>");
	}
	lines.push("</available_skills>");
	return lines.join("\n");
}

function escapeXml(value: string): string {
	return value
		.replace(/&/g, "&amp;")
		.replace(/</g, "&lt;")
		.replace(/>/g, "&gt;")
		.replace(/"/g, "&quot;")
		.replace(/'/g, "&apos;");
}
