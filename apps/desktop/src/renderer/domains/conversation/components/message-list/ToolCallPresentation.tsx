import { SwarmTimelineCard } from "@domains/swarm/components/SwarmTimelineCard";
import { SWARM_SPAWN_TOOL } from "@domains/swarm/swarm-timeline";
import type { ToolCallBlock } from "@shared/store/atoms";
import { memo } from "react";
import { ToolCallBlockView } from "../blocks/ToolCallBlock";
import { useSubagentCardsSession } from "./SubagentCardsScope";
import { SubagentReplyCards } from "./SubagentReplyCards";

interface ToolCallPresentationProps {
	readonly block: ToolCallBlock;
	readonly exportMode?: boolean;
	readonly aliased?: boolean;
}

/**
 * A tool row with the activity it started shown below it: the children of `spawn_agent`, or the swarm
 * card under the `swarm_spawn` call that started the swarm. Raw tool details keep their own disclosure,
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
			{!exportMode && block.toolName === SWARM_SPAWN_TOOL ? <SwarmSpawnCard block={block} /> : null}
		</div>
	);
});

/** The swarm card under the call that spawned the swarm's first worker, in this conversation's session. */
function SwarmSpawnCard({ block }: { readonly block: ToolCallBlock }): JSX.Element | null {
	return <SwarmTimelineCard block={block} sessionId={useSubagentCardsSession()} />;
}
