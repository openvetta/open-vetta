import type { ModelCallFrameCompositionContext, RuntimeToolDefinition } from "@vetta/runtime-core/kernel";
import { createMcpRuntimeTool, type IMcpClient, type McpTool } from "@vetta/runtime-mcp";
import { describe, expect, it } from "vitest";
import { createCodingAgentToolProjectionPipeline } from "../src/tool-policy/tool-projection-policy.js";

// openvetta/open-vetta#109: what FastMCP emits for
// `read_note(path: str, section: str | None = None, limit: int | None = None)`.
const READ_NOTE: McpTool = {
	name: "read_note",
	description: "Read one note.",
	inputSchema: {
		type: "object",
		properties: {
			path: { type: "string", title: "Path" },
			section: { anyOf: [{ type: "string" }, { type: "null" }], default: null, title: "Section" },
			limit: { anyOf: [{ type: "integer" }, { type: "null" }], default: null, title: "Limit" },
		},
		required: ["path"],
	},
};

// A TypeScript SDK (zod `.optional()`) style schema: optional parameters do not accept null.
const UPDATE_MEMORY: McpTool = {
	name: "update_memory",
	description: "Edit one memory.",
	inputSchema: {
		type: "object",
		properties: {
			uri: { type: "string" },
			old_string: { type: "string" },
			new_string: { type: "string" },
			append: { type: "string" },
			priority: { type: "integer" },
			options: {
				type: "object",
				properties: { dryRun: { type: "boolean" }, tag: { type: "string" } },
			},
		},
		required: ["uri"],
	},
};

const WRITE_NOTE: McpTool = {
	name: "write_note",
	description: "Write one note.",
	inputSchema: {
		type: "object",
		properties: {
			title: { type: "string", minLength: 1, description: "Note title" },
			content: { type: "string" },
		},
		required: ["title", "content"],
	},
};

describe("MCP tool call through the Coding Agent projection", () => {
	it("calls the server with only the arguments the model provided", async () => {
		const { tool, calls } = projectedMcpTool(READ_NOTE);

		await callAsModel(tool, { path: "notes/a.md", description: "Read the note" });

		expect(calls).toEqual([{ name: "read_note", args: { path: "notes/a.md" } }]);
	});

	it("passes explicit nulls for nullable parameters through instead of coercing them to empty values", async () => {
		const { tool, calls } = projectedMcpTool(READ_NOTE);

		await callAsModel(tool, { path: "notes/a.md", section: null, limit: null });

		expect(calls).toEqual([{ name: "read_note", args: { path: "notes/a.md", section: null, limit: null } }]);
	});

	it("still accepts a numeric string for an integer parameter", async () => {
		const { tool, calls } = projectedMcpTool(READ_NOTE);

		await callAsModel(tool, { path: "notes/a.md", limit: "20" });

		expect(calls).toEqual([{ name: "read_note", args: { path: "notes/a.md", limit: 20 } }]);
	});

	it("treats null for an optional non-nullable parameter as omitted", async () => {
		const { tool, calls } = projectedMcpTool(UPDATE_MEMORY);

		await callAsModel(tool, {
			uri: "memory://a",
			append: "new line",
			old_string: null,
			new_string: null,
			priority: null,
			options: { dryRun: null, tag: "daily" },
		});

		expect(calls).toEqual([
			{
				name: "update_memory",
				args: { uri: "memory://a", append: "new line", options: { tag: "daily" } },
			},
		]);
	});

	it("sends false, 0 and an empty string of optional parameters to the server", async () => {
		const { tool, calls } = projectedMcpTool(UPDATE_MEMORY);
		const args = { uri: "memory://a", old_string: "draft", new_string: "", priority: 0, options: { dryRun: false } };

		await callAsModel(tool, args);

		expect(calls).toEqual([{ name: "update_memory", args }]);
	});

	it("rejects an empty title locally with the server's own constraint instead of calling the server", async () => {
		const { tool, calls } = projectedMcpTool(WRITE_NOTE);

		await expect(callAsModel(tool, { title: "", content: "body" })).rejects.toThrow(
			"title: must NOT have fewer than 1 characters",
		);
		expect(calls).toEqual([]);
	});

	it("tells the model that optional non-nullable parameters may be null", () => {
		const { tool } = projectedMcpTool(UPDATE_MEMORY);

		expect(tool.inputSchema).toMatchObject({
			required: ["uri"],
			properties: {
				uri: { type: "string" },
				old_string: { anyOf: [{ type: "null" }, { type: "string" }] },
			},
		});
	});
});

function projectedMcpTool(mcpTool: McpTool): {
	readonly tool: RuntimeToolDefinition;
	readonly calls: { readonly name: string; readonly args: unknown }[];
} {
	const calls: { name: string; args: unknown }[] = [];
	const client = {
		async callTool(name: string, args: unknown) {
			calls.push({ name, args });
			return { content: [{ type: "text" as const, text: "ok" }] };
		},
	} as unknown as IMcpClient;
	const base = createMcpRuntimeTool(mcpTool, client, "demo");
	const tool = createCodingAgentToolProjectionPipeline()
		.projectTools(new Map([[base.name, base]]), frameContext())
		.get(base.name);
	if (!tool) throw new Error("Projected MCP Tool is missing");
	return { tool, calls };
}

/** Mirrors the Turn engine: validate the model's arguments, then execute with the decoded input. */
async function callAsModel(tool: RuntimeToolDefinition, args: Record<string, unknown>) {
	if (!tool.validateInput) throw new Error("Projected MCP Tool is missing input validation");
	const input = tool.validateInput(args);
	return tool.execute({
		sessionId: "session-1",
		turnId: "turn-1",
		toolCallId: "call-1",
		input,
		signal: new AbortController().signal,
	});
}

function frameContext(): ModelCallFrameCompositionContext {
	return {
		sessionId: "session-1",
		turnId: "turn-1",
		messages: [],
		signal: new AbortController().signal,
		frame: { instructions: [], tools: new Map() },
	};
}
