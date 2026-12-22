import { Button } from "@vetta-org/ui/button";
import { ButtonGroup, ButtonGroupItem } from "@vetta-org/ui/button-group";
import { cn } from "@vetta-org/ui/utils";
import type { JSX, ReactNode } from "react";
import { SwarmBoardView } from "./SwarmBoardView";
import { SwarmHiveView } from "./SwarmHiveView";
import { SwarmOverviewView } from "./SwarmOverviewView";
import type { SwarmLabels } from "./swarm-labels";
import { SwarmMotionScope } from "./swarm-motion";
import { formatSwarmCost, type SwarmMemberId, type SwarmViewModel, swarmCounts } from "./swarm-view-model";

export type SwarmPanelMode = "overview" | "board" | "hive" | "landings";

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
	/** The host remembers the last choice; the overview is the default. */
	readonly mode: SwarmPanelMode;
	readonly onModeChange: (mode: SwarmPanelMode) => void;
	readonly selectedId: SwarmMemberId | null;
	readonly onSelectMember: (id: SwarmMemberId) => void;
	/** Open a member's record; the coordinator's record is the conversation itself. */
	readonly onOpenMember: (id: SwarmMemberId) => void;
	/** Shows the 【结束蜂群】 action when given. */
	readonly onEndSwarm?: () => void;
	/** The host's picker between the session's swarms, at the right of the top row; omitted when there is one. */
	readonly switcher?: ReactNode;
	/** The host's log of landed and discarded changes; its view is offered only when given. */
	readonly landings?: ReactNode;
	/** Freeze all motion, e.g. while the panel is hidden or the window has lost focus. */
	readonly motionPaused?: boolean;
	readonly className?: string;
}

const MODES: readonly SwarmPanelMode[] = ["overview", "board", "hive", "landings"];

/**
 * The swarm tab of the activity panel: the switch between its views on the left of the top row and the host's swarm
 * picker on the right, the chosen view, then a footer with the summary and 【结束蜂群】.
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
	landings,
	motionPaused = false,
	className,
}: SwarmPanelViewProps): JSX.Element {
	const modeLabel: Readonly<Record<SwarmPanelMode, string>> = {
		overview: labels.viewOverview,
		board: labels.viewBoard,
		hive: labels.viewHive,
		landings: labels.viewLandings,
	};
	const modes = landings ? MODES : MODES.filter((key) => key !== "landings");
	// The remembered view may be one this swarm does not have yet.
	const shown = modes.includes(mode) ? mode : "overview";
	return (
		<SwarmMotionScope motionPaused={motionPaused} className={cn("flex min-h-0 flex-1 flex-col", className)}>
			<div className="flex shrink-0 items-center gap-3 px-[18px] pt-3 pb-1.5">
				<ButtonGroup variant="flat" data-swarm-mode className="shrink-0">
					{modes.map((key) => (
						<ButtonGroupItem
							key={key}
							label={modeLabel[key]}
							active={shown === key}
							aria-pressed={shown === key}
							onClick={() => onModeChange(key)}
						/>
					))}
				</ButtonGroup>
				{switcher ? <div className="ml-auto min-w-0 shrink">{switcher}</div> : null}
			</div>
			{shown === "overview" ? (
				<SwarmOverviewView
					model={model}
					labels={labels}
					selectedId={selectedId}
					onSelectMember={onSelectMember}
					onOpenWorker={onOpenMember}
				/>
			) : shown === "landings" ? (
				landings
			) : shown === "board" ? (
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
			<div data-swarm-footer className="flex shrink-0 items-center gap-3 px-[18px] pt-1.5 pb-3">
				<div data-swarm-summary className="min-w-0 flex-1 truncate text-[12px] text-muted-foreground tabular-nums">
					{swarmSummaryLine(model, labels)}
				</div>
				{onEndSwarm ? (
					<Button variant="ghost" size="xs" onClick={onEndSwarm} className="shrink-0">
						{labels.endSwarm}
					</Button>
				) : null}
			</div>
		</SwarmMotionScope>
	);
}
