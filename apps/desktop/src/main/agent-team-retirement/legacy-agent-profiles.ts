import {
	DESIGN_SKILL_NAME,
	DESIGNER_BLUEPRINT_ID,
	RETIRED_HOST_PROFILE_IDS,
	retiredPresetPersona,
} from "./retired-agent-personas.js";

/**
 * An agent profile as either retired store kept it: an entry of `agent-profiles/profiles.json`, or an
 * `agent.json` of the Agent Team configuration tree. Migration input only (ADR-0186).
 */
export interface LegacyAgentProfile {
	readonly id: string;
	readonly name: string;
	readonly description: string;
	readonly mentionHandle: string;
	readonly blueprintId: string;
	/** A Team-only copy lived and dies with its Team; only library profiles were the user's to keep. */
	readonly scope: "library" | "team";
	readonly systemPrompt?: string;
	/** A plugin or the host laid it down; the user never created it. */
	readonly provided: boolean;
	/** The capabilities the profile was limited to; undefined when it used everything that was enabled. */
	readonly abilities?: LegacyAgentAbilities;
}

export interface LegacyAgentAbilities {
	readonly skills: readonly string[];
	readonly mcpServers: readonly string[];
	readonly plugins: readonly string[];
}

/**
 * Reads one stored profile. Text fields stored in sibling files (`description.md`, `system-prompt.md`) are passed
 * in; undefined when the record has no id or name.
 */
export function parseLegacyAgentProfile(
	value: unknown,
	files: { readonly description?: string; readonly systemPrompt?: string } = {},
): LegacyAgentProfile | undefined {
	if (!isRecord(value) || typeof value.id !== "string" || typeof value.name !== "string") return undefined;
	const description = files.description ?? (typeof value.description === "string" ? value.description : "");
	const systemPrompt = (
		files.systemPrompt ?? (typeof value.systemPrompt === "string" ? value.systemPrompt : "")
	).trim();
	const abilities = parseAbilities(value.abilities);
	return {
		id: value.id,
		name: value.name,
		description: description.trim(),
		mentionHandle: typeof value.mentionHandle === "string" ? value.mentionHandle : "",
		blueprintId: typeof value.blueprintId === "string" ? value.blueprintId : "",
		scope: isRecord(value.scope) && value.scope.kind === "team" ? "team" : "library",
		...(systemPrompt ? { systemPrompt } : {}),
		provided: isRecord(value.source) || RETIRED_HOST_PROFILE_IDS.has(value.id),
		...(abilities ? { abilities } : {}),
	};
}

/** The persona the profile ran on: its own prompt, else the built-in preset it was created from. */
export function agentPersona(profile: LegacyAgentProfile): string | undefined {
	if (profile.systemPrompt) return profile.systemPrompt;
	if (profile.blueprintId === DESIGNER_BLUEPRINT_ID) {
		return `You are the Vetta Design designer. Use the \`${DESIGN_SKILL_NAME}\` skill (\`/skill:${DESIGN_SKILL_NAME}\`) for every design task and follow its core principles.`;
	}
	return retiredPresetPersona(profile.blueprintId);
}

/** `all`, or a selection with nothing in it, imposed no limit. */
function parseAbilities(value: unknown): LegacyAgentAbilities | undefined {
	if (!isRecord(value) || value.selectionMode === "all") return undefined;
	const abilities = {
		skills: strings(value.skills),
		mcpServers: strings(value.mcpServers),
		plugins: strings(value.plugins),
	};
	const empty = abilities.skills.length + abilities.mcpServers.length + abilities.plugins.length === 0;
	return empty ? undefined : abilities;
}

function strings(value: unknown): readonly string[] {
	return Array.isArray(value) ? value.filter((item): item is string => typeof item === "string") : [];
}

function isRecord(value: unknown): value is Record<string, unknown> {
	return typeof value === "object" && value !== null && !Array.isArray(value);
}
