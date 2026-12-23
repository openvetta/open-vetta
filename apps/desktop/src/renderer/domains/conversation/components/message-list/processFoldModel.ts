import type { ContentBlock } from "@shared/store/atoms";
import type { AssistantFoldData } from "./messageBlockModel";
import { type WorkSegment, workSegmentKey } from "./progressGroupModel";

function blocksOf(segment: WorkSegment): readonly ContentBlock[] {
	return segment.type === "single" || segment.type === "progress_divider" ? [segment.block] : segment.blocks;
}

interface ProcessFoldInput {
	readonly segments: readonly WorkSegment[];
	readonly foldData: AssistantFoldData | null;
	/** 已批准的计划等，收起时也要留在列表里的调用。 */
	readonly pinnedToolCallIds: ReadonlySet<string>;
	/** 插件自定义 UI 工具：作者主动给用户看的产物，不收起。 */
	readonly customToolNames: ReadonlySet<string>;
}

/**
 * 还没有最终答案（回复进行中，或中途停下）时，收起状态要藏起的分段。
 *
 * 留下的是「此刻」：最新一段文字、最后一步、仍在执行的调用，以及结束后本来也会留下的内容，
 * 于是收尾时画面不变。文字要等下一段文字出现才收起，不会在读到一半时因为开始调用工具而消失。
 */
export function selectFoldedSegmentKeys({
	segments,
	foldData,
	pinnedToolCallIds,
	customToolNames,
}: ProcessFoldInput): ReadonlySet<string> {
	const isArtifact = (block: ContentBlock) => block.type === "tool_call" && customToolNames.has(block.toolName);
	// 产物之前没有过程可收：结束后整条都会显示，进行中也不折。
	if (!foldData && segments.some((segment) => blocksOf(segment).some(isArtifact))) return new Set();

	const answer = new Set<ContentBlock>(foldData?.answerBlocks);
	const lastTextIndex = segments.reduce(
		(last, segment, index) =>
			segment.type === "single" && segment.block.type === "text" && segment.block.text.trim() ? index : last,
		-1,
	);
	const folded = new Set<string>();
	for (const [index, segment] of segments.entries()) {
		if (index === segments.length - 1 || index === lastTextIndex) continue;
		const stays = blocksOf(segment).some(
			(block) =>
				answer.has(block) ||
				(block.type === "tool_call" && (block.status === "pending" || pinnedToolCallIds.has(block.toolCallId))),
		);
		if (!stays) folded.add(workSegmentKey(segment));
	}
	return folded;
}
