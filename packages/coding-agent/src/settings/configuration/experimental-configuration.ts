import type { RuntimeConfigurationDefinition, RuntimeConfigurationJsonObject } from "@vetta/runtime-core/configuration";

export const CODING_AGENT_EXPERIMENTAL_CONFIGURATION_ID = "coding.experimental";

export interface CodingAgentExperimentalConfiguration extends RuntimeConfigurationJsonObject {
	/** Adds the `codemode` tool: the model writes a script that calls tools in a sandbox. */
	readonly codemode: boolean;
}

export const CODING_AGENT_EXPERIMENTAL_CONFIGURATION = Object.freeze({
	id: CODING_AGENT_EXPERIMENTAL_CONFIGURATION_ID,
	schemaVersion: 1,
	descriptor: {
		title: "Experimental features",
		description: "Features that are still being tuned and may change or be removed.",
		schema: {
			type: "object",
			additionalProperties: false,
			required: ["codemode"],
			properties: {
				codemode: { type: "boolean" },
			},
		},
		presentation: {
			group: "experimental",
			order: ["codemode"],
		},
	},
	codec: { decode: decodeCodingAgentExperimentalConfiguration },
	defaultValue: { codemode: false },
	apply: "next-turn",
} satisfies RuntimeConfigurationDefinition<CodingAgentExperimentalConfiguration>);

function decodeCodingAgentExperimentalConfiguration(value: unknown): CodingAgentExperimentalConfiguration {
	if (typeof value !== "object" || value === null || Array.isArray(value)) {
		throw new TypeError("Invalid experimental features configuration");
	}
	const codemode = (value as Record<string, unknown>).codemode;
	if (typeof codemode !== "boolean")
		throw new TypeError("Invalid experimental features configuration field: codemode");
	return { codemode };
}
