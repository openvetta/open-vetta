import type Anthropic from "@anthropic-ai/sdk";
import type { Tool } from "../../types.js";

export function normalizeAnthropicToolCallId(id: string): string {
	return id.replace(/[^a-zA-Z0-9_-]/g, "_").slice(0, 64);
}

export function convertTools(tools: Tool[]): Anthropic.Messages.Tool[] {
	return tools.map((tool) => {
		const jsonSchema = tool.parameters as {
			properties?: Record<string, unknown>;
			required?: string[];
		};
		return {
			name: tool.name,
			description: tool.description,
			input_schema: {
				type: "object",
				properties: jsonSchema.properties || {},
				required: jsonSchema.required || [],
			},
		};
	});
}
