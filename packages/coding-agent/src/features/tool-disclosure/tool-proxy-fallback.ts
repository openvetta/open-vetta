import type { ToolProxy } from "@vetta/ai";
import type { RuntimeToolDefinition } from "@vetta/runtime-core/kernel";

export interface ToolProxyMisuseDetails {
	readonly kind: "tool_proxy_misuse";
}

/**
 * Answers a call to the proxy that could not be decoded into a call to the tool it names. A decoded
 * call runs as the real tool, so this entry only ever sees calls without a usable `name`.
 */
export function createToolProxyFallback(proxy: ToolProxy): RuntimeToolDefinition {
	return {
		name: proxy.name,
		label: "Call Tool",
		description: proxy.description,
		inputSchema: { type: "object", additionalProperties: true },
		async execute() {
			return {
				content: [
					{
						type: "text",
						text: `${proxy.name} did not run: its input needs a non-empty "name" (the exact name of a loaded tool) and an "arguments" object. Call it as ${proxy.name}({ "name": "<tool name>", "arguments": { ... } }). Load a tool with tool_search first if you have not.`,
					},
				],
				details: { kind: "tool_proxy_misuse" } satisfies ToolProxyMisuseDetails,
				isError: true,
			};
		},
	};
}
