import type { ToolCallBlock } from "@shared/store/atoms";
import { describe, expect, it } from "vitest";
import { isSummarizedTool, summarizeToolGroup } from "./groupSummaryModel";

let id = 0;
const call = (toolName: string, args = {}, status: ToolCallBlock["status"] = "success"): ToolCallBlock => ({
	type: "tool_call",
	toolCallId: `c${id++}`,
	toolName,
	args,
	status,
});
const summary = (...blocks: ToolCallBlock[]) =>
	summarizeToolGroup(blocks, (block) => block.toolName).map(({ kind, count, names }) => names ?? `${kind}:${count}`);

describe("工具组摘要", () => {
	it("改文件排最前，其次命令、其他工具，查看类最后", () => {
		expect(
			summary(
				call("read", { path: "/p/a.ts" }),
				call("grep"),
				call("current_time"),
				call("bash"),
				call("edit", { path: "/p/a.ts" }),
				call("bash"),
			),
		).toEqual([["a.ts"], "commands:2", ["current_time"], "reads:1", "searches:1"]);
	});

	it("同一文件只算一次，超过两个文件改说数量", () => {
		const edit = (path: string) => call("edit", { path });
		expect(summary(edit("/p/a.ts"), edit("/p/a.ts"), edit("C:\\p\\b.ts"))).toEqual([["a.ts", "b.ts"]]);
		expect(summary(edit("a"), edit("b"), call("write", { path: "c" }))).toEqual(["editedCount:3"]);
	});

	it("失败的编辑、取消的调用和内部记录不算做过的事", () => {
		expect(
			summary(call("edit", { path: "a" }, "error"), call("bash", {}, "cancelled"), call("todo"), call("progress")),
		).toEqual([]);
		// 命令失败了也确实运行过。
		expect(summary(call("bash", {}, "error"))).toEqual(["commands:1"]);
	});

	it("有自己界面的工具单独出现时不改成摘要", () => {
		expect(["bash", "edit", "read"].every(isSummarizedTool)).toBe(true);
		expect(["ask_user_question", "spawn_agent", "codemode"].some(isSummarizedTool)).toBe(false);
	});
});
