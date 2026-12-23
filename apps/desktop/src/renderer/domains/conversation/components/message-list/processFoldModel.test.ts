import type { ContentBlock, ToolCallBlock } from "@shared/store/atoms";
import { describe, expect, it } from "vitest";
import { getAssistantFoldData } from "./messageBlockModel";
import { selectFoldedSegmentKeys } from "./processFoldModel";
import { groupBlocksForWork, workSegmentKey } from "./progressGroupModel";

const CUSTOM = new Set(["artifact"]);
const text = (id: string): ContentBlock => ({ type: "text", id, text: id });
const tool = (id: string, status: ToolCallBlock["status"] = "success", toolName = "read"): ToolCallBlock => ({
	type: "tool_call",
	toolCallId: id,
	toolName,
	args: {},
	status,
});
const progress = (label: string): ToolCallBlock => ({ ...tool(label, "success", "progress"), args: { label } });

/** 收起状态下仍看得见的块（工具组列出组内每个调用）。 */
function visible(blocks: ContentBlock[], pinned: ReadonlySet<string> = new Set()): string[] {
	const segments = groupBlocksForWork(blocks, CUSTOM, true, pinned);
	const folded = selectFoldedSegmentKeys({
		segments,
		foldData: getAssistantFoldData(blocks, CUSTOM),
		pinnedToolCallIds: pinned,
		customToolNames: CUSTOM,
	});
	return segments
		.filter((segment) => !folded.has(workSegmentKey(segment)))
		.flatMap((segment) => (segment.type === "single" ? [segment.block] : "blocks" in segment ? segment.blocks : []))
		.map((block) => ("toolCallId" in block ? block.toolCallId : block.id));
}

describe("进行中的回复收起时", () => {
	it("开始调用工具不会收走正在读的那段文字，等下一段文字出现才收起", () => {
		const blocks = [text("先看看"), tool("t1"), text("找到了"), tool("t2", "pending")];
		expect(visible(blocks)).toEqual(["找到了", "t2"]);
		expect(visible([...blocks.slice(0, 3), tool("t2"), text("结论")])).toEqual(["结论"]);
	});

	it("多个阶段只留当前阶段", () => {
		expect(visible([progress("读代码"), tool("t1"), progress("改代码"), tool("t2")])).toEqual(["t2"]);
	});

	it("仍在执行的调用、已批准的计划与插件产物一直可见", () => {
		expect(visible([tool("slow", "pending"), text("同时"), tool("t2"), text("继续")])).toEqual(["slow", "继续"]);
		expect(visible([tool("plan"), tool("t1"), text("动手"), tool("t2")], new Set(["plan"]))).toContain("plan");
		expect(visible([tool("t1"), text("看图"), tool("art", "success", "artifact"), tool("t2"), text("完")])).toEqual([
			"看图",
			"art",
			"t2",
			"完",
		]);
	});

	it("只有一步时没有东西可折", () => {
		expect(visible([tool("t1", "pending")])).toEqual(["t1"]);
	});

	it("收尾时留下的内容与完成后的答案一致", () => {
		const blocks = [text("开头"), tool("t1"), text("中间"), tool("t2"), text("最终答案")];
		expect(visible(blocks)).toEqual(
			getAssistantFoldData(blocks, CUSTOM)?.answerBlocks.map((block) => "id" in block && block.id),
		);
	});
});
