import type { RuntimeConfigurationDefinition, RuntimeConfigurationJsonObject } from "@vetta/runtime-core/configuration";
import type { ToolDisclosureMode } from "../../tool-policy/disclosure/contracts.js";

export const CODING_AGENT_TOOLS_CONFIGURATION_ID = "coding.tools";

export interface CodingAgentToolsConfiguration extends RuntimeConfigurationJsonObject {
	/** true = progressive disclosure (default). false = send every eligible tool in full. */
	readonly loadOnDemand: boolean;
}

export const CODING_AGENT_TOOLS_CONFIGURATION = Object.freeze({
	id: CODING_AGENT_TOOLS_CONFIGURATION_ID,
	schemaVersion: 1,
	descriptor: {
		title: "Tool loading",
		description: "Controls whether non-core tools are loaded on demand or sent in full with every request.",
		schema: {
			type: "object",
			additionalProperties: false,
			required: ["loadOnDemand"],
			properties: {
				loadOnDemand: { type: "boolean" },
			},
		},
		presentation: {
			group: "tools",
			order: ["loadOnDemand"],
		},
	},
	codec: { decode: decodeCodingAgentToolsConfiguration },
	defaultValue: { loadOnDemand: true },
	apply: "next-turn",
} satisfies RuntimeConfigurationDefinition<CodingAgentToolsConfiguration>);

export function toToolDisclosureMode(configuration: CodingAgentToolsConfiguration): ToolDisclosureMode {
	return configuration.loadOnDemand ? "progressive" : "full";
}

function decodeCodingAgentToolsConfiguration(value: unknown): CodingAgentToolsConfiguration {
	if (typeof value !== "object" || value === null || Array.isArray(value)) {
		throw new TypeError("Invalid tool loading configuration");
	}
	const loadOnDemand = (value as Record<string, unknown>).loadOnDemand;
	if (typeof loadOnDemand !== "boolean") throw new TypeError("Invalid tool loading configuration field: loadOnDemand");
	return { loadOnDemand };
}
