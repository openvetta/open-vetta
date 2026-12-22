import type { ToolCallBlock } from "@shared/store/atoms";
import { memo } from "react";
import { ToolCallBlockView } from "../blocks/ToolCallBlock";
import { SubagentReplyCards } from "./SubagentReplyCards";

interface ToolCallPresentationProps {
	readonly block: ToolCallBlock;
	readonly exportMode?: boolean;
	readonly aliased?: boolean;
}

/**
 * A tool row with the children `spawn_agent` started shown below it. Raw tool details keep their own disclosure,
 * so expanding or collapsing them never hides that activity.
 */
export const ToolCallPresentation = memo(function ToolCallPresentation({
	block,
	exportMode = false,
	aliased = false,
}: ToolCallPresentationProps): JSX.Element {
	return (
		<div className="min-w-0 w-full">
			<ToolCallBlockView block={block} exportMode={exportMode} aliased={aliased} />
			{!exportMode && block.toolName === "spawn_agent" ? <SubagentReplyCards toolCallId={block.toolCallId} /> : null}
		</div>
	);
});
