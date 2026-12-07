// @vitest-environment jsdom

import type { ToolCallBlock } from "@shared/store/atoms";
import { describe, expect, it } from "vitest";
import { toolCallDurationMs, toolCallIconColorClass, toolLabel } from "./parse-tool";

function block(toolName: string, args: Record<string, unknown>): ToolCallBlock {
	return {
		type: "tool_call",
		toolCallId: "call-1",
		toolName,
		args,
		status: "success",
	};
}

describe("toolCallIconColorClass", () => {
	it("paints success green and keeps pending muted", () => {
		expect(toolCallIconColorClass("success")).toBe("text-emerald-400");
		expect(toolCallIconColorClass("pending")).toBe("text-muted-foreground/50");
	});

	it("paints the icon when the call failed", () => {
		expect(toolCallIconColorClass("error")).toBe("text-destructive/70");
		expect(toolCallIconColorClass("success", true)).toBe("text-destructive/70");
	});
});

describe("tool disclosure cards", () => {
	const loaded = {
		kind: "loaded" as const,
		query: "select:render_chart,generate_image",
		activated: [
			{ name: "render_chart", summary: "Render a chart" },
			{ name: "generate_image", summary: "Generate an image" },
		],
		alreadyActive: [],
	};

	it("shows which tools tool_search loaded", () => {
		const search = { ...block("tool_search", { query: "chart image" }), uiDetails: { toolSearch: loaded } };
		expect(toolLabel(search)).toEqual({ name: "tool_search", detail: "render_chart, generate_image" });
	});

	it("falls back to the query while the search is running or matched nothing", () => {
		expect(toolLabel(block("tool_search", { query: "chart image" }))).toEqual({
			name: "tool_search",
			detail: "chart image",
		});
		const empty = {
			...block("tool_search", { query: "zzz" }),
			uiDetails: { toolSearch: { ...loaded, activated: [] } },
		};
		expect(toolLabel(empty).detail).toBe("zzz");
	});

	it("labels a call to an unloaded tool as a normal step, not a failure", () => {
		const details = { toolSearch: { kind: "not_loaded" as const, toolName: "generate_image" } };
		const called = {
			...block("generate_image", { prompt: "a cat" }),
			status: "error" as const,
			isError: true,
			uiDetails: details,
		};
		expect(toolLabel(called).name).toBe("generate_image");
		expect(toolLabel(called).detail).not.toBe("");
		expect(toolCallIconColorClass("error", true, details)).toBe("text-muted-foreground/60");
		expect(toolCallIconColorClass("error", true)).toBe("text-destructive/70");
	});
});

describe("toolCallDurationMs", () => {
	it("shows the live elapsed ticker while pending", () => {
		expect(toolCallDurationMs("pending", undefined, 0)).toBe(0);
		expect(toolCallDurationMs("pending", undefined, 1500)).toBe(1500);
		expect(toolCallDurationMs("pending", 5000, null)).toBeNull();
	});

	it("shows the recorded duration for completed calls, including sub-second", () => {
		expect(toolCallDurationMs("success", 12, null)).toBe(12);
		expect(toolCallDurationMs("success", 1200, null)).toBe(1200);
		expect(toolCallDurationMs("error", 2400, null)).toBe(2400);
		expect(toolCallDurationMs("success", undefined, null)).toBeNull();
	});
});

describe("toolLabel", () => {
	it("uses the model-authored call description as the Work-mode primary label", () => {
		expect(
			toolLabel(
				block("read", {
					description: "核对团队会话的展示逻辑",
					path: "C:/workspace/teamChatModel.ts",
				}),
				true,
			),
		).toEqual({
			name: "核对团队会话的展示逻辑",
			detail: "C:/workspace/teamChatModel.ts",
		});
	});

	it("keeps the technical name primary outside Work mode", () => {
		expect(toolLabel(block("custom_tool", { description: "执行自定义操作" }))).toEqual({
			name: "custom_tool",
			detail: "执行自定义操作",
		});
	});

	it("uses the call description for MCP tools in Work mode", () => {
		expect(
			toolLabel(block("mcp_github_search_code", { description: "查找重复会话的实现", path: "src" }), true),
		).toEqual({ name: "查找重复会话的实现", detail: "src" });
	});
});
