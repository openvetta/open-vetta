import { Button } from "@vetta-org/ui/button";
import { cn } from "@vetta-org/ui/utils";
import type { JSX } from "react";
import { SegmentedControl } from "../shared/SegmentedControl";
import { SwarmBoardView } from "./SwarmBoardView";
import { SwarmHiveView } from "./SwarmHiveView";
import type { SwarmLabels } from "./swarm-labels";
import { SwarmMotionScope } from "./swarm-motion";
import { formatSwarmCost, type SwarmMemberId, type SwarmViewModel, swarmCounts } from "./swarm-view-model";

export type SwarmPanelMode = "board" | "hive";

/**
 * 「N 个工蜂 · M 个在忙 · $1.27」, 「已暂停 · N 个工蜂 · 改动都还在」 while paused, 「已结束 · N 个工蜂 · $1.27」
 * once over (every worker has retired, so it counts them all).
 */
export function swarmSummaryLine(model: SwarmViewModel, labels: SwarmLabels): string {
	if (model.ended) return labels.summaryEnded(model.workers.length, formatSwarmCost(model.totalCostUsd));
	const counts = swarmCounts(model.workers);
	return model.paused
		? labels.summaryPaused(counts.workers)
		: labels.summary(counts.workers, counts.busy, formatSwarmCost(model.totalCostUsd));
}

export interface SwarmPanelViewProps {
	readonly model: SwarmViewModel;
	readonly labels: SwarmLabels;
	/** The host remembers the last choice; the board is the default. */
	readonly mode: SwarmPanelMode;
	readonly onModeChange: (mode: SwarmPanelMode) => void;
	readonly selectedId: SwarmMemberId | null;
	readonly onSelectMember: (id: SwarmMemberId) => void;
	/** Open a member's record; the coordinator's record is the conversation itself. */
	readonly onOpenMember: (id: SwarmMemberId) => void;
	/** Shows the 【结束蜂群】 action when given. */
	readonly onEndSwarm?: () => void;
	/** Freeze all motion, e.g. while the panel is hidden or the window has lost focus. */
	readonly motionPaused?: boolean;
	readonly className?: string;
}

/** The swarm tab of the activity panel: shared summary line, board / hive switch, the chosen view. */
export function SwarmPanelView({
	model,
	labels,
	mode,
	onModeChange,
	selectedId,
	onSelectMember,
	onOpenMember,
	onEndSwarm,
	motionPaused = false,
	className,
}: SwarmPanelViewProps): JSX.Element {
	return (
		<SwarmMotionScope motionPaused={motionPaused} className={cn("flex min-h-0 flex-1 flex-col", className)}>
			<div className="flex shrink-0 items-center gap-2 px-[18px] pt-3 pb-1.5">
				<div data-swarm-summary className="min-w-0 flex-1 truncate text-[12px] text-muted-foreground">
					{swarmSummaryLine(model, labels)}
				</div>
				{onEndSwarm ? (
					<Button variant="ghost" size="xs" onClick={onEndSwarm} className="shrink-0">
						{labels.endSwarm}
					</Button>
				) : null}
				<SegmentedControl<SwarmPanelMode>
					items={[
						{ key: "board", label: labels.viewBoard },
						{ key: "hive", label: labels.viewHive },
					]}
					value={mode}
					onChange={onModeChange}
					className="shrink-0"
				/>
			</div>
			{mode === "board" ? (
				<SwarmBoardView model={model} labels={labels} onOpenWorker={onOpenMember} />
			) : (
				<SwarmHiveView
					model={model}
					labels={labels}
					selectedId={selectedId}
					onSelectMember={onSelectMember}
					onOpenMember={onOpenMember}
				/>
			)}
		</SwarmMotionScope>
	);
}
