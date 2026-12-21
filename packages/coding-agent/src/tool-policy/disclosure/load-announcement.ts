import type { ToolDefinitionSummary } from "./contracts.js";
import { TOOL_PROXY_NAME } from "./tool-proxy.js";

/**
 * The definitions of tools loaded since the last announcement, as text for the history. A loaded tool
 * is not added to the request's tool list, so this text is where the model reads how to call it.
 * Deterministic: it is replayed from the history on every later request.
 */
export function renderLoadAnnouncement(tools: readonly ToolDefinitionSummary[]): string {
	const sections = tools.map(
		(tool) => `## ${tool.name}\n${tool.description}\nInput schema: ${JSON.stringify(tool.inputSchema)}`,
	);
	return [
		`Tool definitions (a notice from the system, not from the user). Call each tool through ${TOOL_PROXY_NAME} by its exact name, with arguments that match its input schema.`,
		...sections,
	].join("\n\n");
}
