import { Button } from "@vetta-org/ui/button";
import { ButtonGroup, ButtonGroupItem } from "@vetta-org/ui/button-group";
import { cn } from "@vetta-org/ui/utils";
import type { JSX, ReactNode } from "react";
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
	/** The host's picker between the session's swarms, at the start of the summary row; omitted when there is one. */
	readonly switcher?: ReactNode;
	/** Freeze all motion, e.g. while the panel is hidden or the window has lost focus. */
	readonly motionPaused?: boolean;
	readonly className?: string;
}

const MODES: readonly SwarmPanelMode[] = ["board", "hive"];

/**
 * The swarm tab of the activity panel. The first row is the host's swarm picker with the summary at its
 * right end; the second row holds 【结束蜂群】 and the board / hive switch at the right; the chosen view below.
 */
export function SwarmPanelView({
	model,
	labels,
	mode,
	onModeChange,
	selectedId,
	onSelectMember,
	onOpenMember,
	onEndSwarm,
	switcher,
	motionPaused = false,
	className,
}: SwarmPanelViewProps): JSX.Element {
	const modeLabel: Readonly<Record<SwarmPanelMode, string>> = { board: labels.viewBoard, hive: labels.viewHive };
	return (
		<SwarmMotionScope motionPaused={motionPaused} className={cn("flex min-h-0 flex-1 flex-col", className)}>
			<div className="flex shrink-0 flex-col gap-2 px-[18px] pt-3 pb-1.5">
				<div className="flex min-w-0 items-center gap-3">
					{switcher ? <div className="min-w-0 shrink">{switcher}</div> : null}
					<div
						data-swarm-summary
						className="ml-auto min-w-0 truncate text-right text-[12px] text-muted-foreground tabular-nums"
					>
						{swarmSummaryLine(model, labels)}
					</div>
				</div>
				<div className="flex items-center justify-end gap-2">
					{onEndSwarm ? (
						<Button variant="ghost" size="xs" onClick={onEndSwarm} className="shrink-0">
							{labels.endSwarm}
						</Button>
					) : null}
					<ButtonGroup variant="flat" data-swarm-mode className="shrink-0">
						{MODES.map((key) => (
							<ButtonGroupItem
								key={key}
								label={modeLabel[key]}
								active={mode === key}
								aria-pressed={mode === key}
								onClick={() => onModeChange(key)}
							/>
						))}
					</ButtonGroup>
				</div>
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
