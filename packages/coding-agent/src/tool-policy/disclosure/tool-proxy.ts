import type { ToolProxy } from "@vetta/ai";

/** The tool through which the model calls a tool it loaded in this context window. */
export const TOOL_PROXY_NAME = "call_tool";

export const TOOL_PROXY: ToolProxy = Object.freeze({
	name: TOOL_PROXY_NAME,
	description:
		"Call a tool that you loaded during this conversation with tool_search, by its exact name, with arguments that match the input schema shown when it was loaded. " +
		"Tools in your tool list are called directly, not through call_tool. " +
		"If you no longer have a tool's definition, load it again with tool_search to see it.",
});
