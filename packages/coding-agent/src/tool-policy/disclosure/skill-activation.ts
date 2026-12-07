import type { SkillProvenance } from "../../resources/skills/contracts.js";
import type { ToolOrigin } from "./contracts.js";

export interface SkillActivationInput {
	readonly skill: { readonly name: string; readonly provenance?: SkillProvenance };
	readonly body: string;
	/** Deferred tools the Session knows, in index order; gated tools included. */
	readonly catalog: readonly { readonly name: string; readonly origin: ToolOrigin }[];
}

/**
 * Tools a skill needs loaded: every tool of the plugin that ships the skill, plus every tool the
 * body names as a whole token. Only names with `_` or `-` count as mentions, so plain words such
 * as "memory" never match. The result follows catalog order.
 */
export function resolveSkillActivation(input: SkillActivationInput): readonly string[] {
	const ownerPluginId =
		input.skill.provenance?.kind === "provided" && input.skill.provenance.providerType === "plugin"
			? input.skill.provenance.providerId
			: undefined;
	const mentioned = readMentionedTokens(input.body);
	return input.catalog
		.filter(
			({ name, origin }) =>
				(origin.kind === "plugin" && origin.pluginId === ownerPluginId) ||
				(/[_-]/.test(name) && mentioned.has(name)),
		)
		.map(({ name }) => name);
}

/** Tokens bounded by anything but word characters and `-`, so `vetd_create` matches and `vetd_created` does not. */
function readMentionedTokens(body: string): ReadonlySet<string> {
	return new Set(body.match(/[\w-]+/g) ?? []);
}
