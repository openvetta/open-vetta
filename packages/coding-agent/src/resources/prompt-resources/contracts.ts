import type { EcosystemHookContributionSource } from "@vetta/ecosystem-adapter";
import type { PromptResourceRef } from "@vetta/runtime-core";
import type { SessionResourceRuntime } from "../index.js";
import type { SkillProvenance } from "../skills/contracts.js";

export interface ParsedSkillBlock {
	name: string;
	location: string;
	content: string;
	userMessage: string | undefined;
}

export interface PromptResourceExpansion {
	text: string;
	skillInjection?: string;
	/** The expanded skill, so the Session can load the tools it needs. */
	skill?: { readonly name: string; readonly provenance?: SkillProvenance; readonly body: string };
	promptResourceHookContribution?: EcosystemHookContributionSource;
	/** @deprecated Use promptResourceHookContribution. */
	skillHookContribution?: EcosystemHookContributionSource;
	promptRef?: PromptResourceRef;
}

export interface PromptResourceExpansionDependencies {
	resourceLoader: Pick<SessionResourceRuntime, "getSkills">;
	emitError?: (error: { extensionPath: string; event: string; error: string }) => void;
}
