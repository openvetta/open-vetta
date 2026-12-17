import type { AgentConfigurationSelection } from "@vetta/coding-agent/profile";
import type { AgentProfile } from "../../shared/agent-profiles.js";
import { toAgentConfigurationOverrides } from "./agent-ability-overrides.js";
import { pinnedAbilityContext, resolveAgentBlueprint } from "./agent-blueprint-registry.js";

/** What a session bound to an Agent Profile runs with. */
export interface ResolvedAgentProfile {
	readonly profile: AgentProfile;
	/** Persona prompt, added to the Coding Agent base prompt rather than replacing it. */
	readonly systemPrompt: string;
	/** Ability whitelist; trimming happens here in the main process, the renderer only passes the profile id. */
	readonly agentConfiguration: AgentConfigurationSelection;
}

/**
 * Turns a profile into session input. Ordinary conversations, scheduled tasks and
 * Agent Team members all go through here, so a profile behaves the same wherever it
 * is bound. It resolves again on every session open: edits to the profile's skills
 * or MCP selection apply the next time a session opens.
 *
 * Undefined when neither the profile nor its blueprint has a prompt, which means
 * the blueprint's provider is gone; callers decide whether that is an error.
 */
export function resolveAgentProfile(profile: AgentProfile): ResolvedAgentProfile | undefined {
	const blueprint = resolveAgentBlueprint(profile.blueprintId);
	const systemPrompt = profile.systemPrompt ?? blueprint?.systemPrompt;
	if (!systemPrompt) return undefined;
	return {
		profile,
		systemPrompt,
		agentConfiguration: {
			template: null,
			overrides: toAgentConfigurationOverrides(profile.abilities, pinnedAbilityContext(blueprint)),
		},
	};
}
