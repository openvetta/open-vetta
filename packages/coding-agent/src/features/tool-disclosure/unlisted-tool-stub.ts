import type { RuntimeToolDefinition } from "@vetta/runtime-core/kernel";
import { TOOL_PROXY_NAME } from "../../tool-policy/disclosure/tool-proxy.js";

export interface ToolNotLoadedDetails {
	readonly kind: "tool_not_loaded";
	readonly toolName: string;
}

/**
 * Stands in for a deferred tool the model called before loading it. It never runs the real tool:
 * the model has not read the tool's rules, and arguments guessed from a one-line index are unreliable.
 * Instead it loads the tool; the tool's definition follows in the same result as a load announcement,
 * so the retry is informed.
 */
export function createUnlistedToolStub(
	tool: RuntimeToolDefinition,
	load: (toolName: string) => void,
): RuntimeToolDefinition {
	return {
		name: tool.name,
		label: tool.label,
		description: tool.description,
		inputSchema: { type: "object", additionalProperties: true },
		async execute() {
			load(tool.name);
			return {
				content: [
					{
						type: "text",
						text: [
							`${tool.name} was not loaded, so this call did not run. It is loaded now; its definition follows.`,
							`Call ${tool.name} again through ${TOOL_PROXY_NAME} with arguments that match its input schema.`,
						].join("\n"),
					},
				],
				details: { kind: "tool_not_loaded", toolName: tool.name } satisfies ToolNotLoadedDetails,
				isError: true,
			};
		},
	};
}
