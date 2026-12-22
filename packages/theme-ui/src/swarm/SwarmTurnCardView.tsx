import { cn } from "@vetta-org/ui/utils";
import type { JSX } from "react";
import { SWARM_COORDINATOR_COLOR, swarmWorkerColor } from "./pixel-bee-data";
import { SwarmBeeTile } from "./SwarmBeeTile";
import { SwarmTaskCell } from "./SwarmTaskCell";
import { memberDisplayName, type SwarmLabels, swarmStatusText } from "./swarm-labels";
import { SwarmMotionScope } from "./swarm-motion";
import {
	formatSwarmCost,
	type SwarmViewModel,
	swarmCounts,
	swarmRoster,
	swarmTaskProgress,
	visibleBeeState,
} from "./swarm-view-model";

/** Bees shown on the card before the rest collapse into 「+N」. */
export const SWARM_CARD_MAX_BEES = 6;

/** 「3 个在忙 · 1 个受阻 · 2 处未落地 · $1.27」; zero counts are left out, the cost never is. */
export function swarmCardSummary(model: SwarmViewModel, labels: SwarmLabels): string {
	if (model.ended) return labels.summaryEnded(model.workers.length, formatSwarmCost(model.totalCostUsd));
	const counts = swarmCounts(model.workers);
	const parts: string[] = [];
	if (model.paused) parts.push(labels.state.paused);
	else if (counts.busy > 0) parts.push(labels.cardBusy(counts.busy));
	if (counts.blocked > 0 && !model.paused) parts.push(labels.cardBlocked(counts.blocked));
	if (counts.unlanded > 0) parts.push(labels.cardUnlanded(counts.unlanded));
	parts.push(formatSwarmCost(model.totalCostUsd));
	return parts.join(" · ");
}

export interface SwarmTurnCardViewProps {
	readonly model: SwarmViewModel;
	readonly labels: SwarmLabels;
	/** Open the swarm tab of the activity panel. */
	readonly onOpen: () => void;
	/** Freeze the bees while the card is scrolled out of view. */
	readonly motionPaused?: boolean;
	readonly className?: string;
}

/**
 * The swarm's card at the end of the conversation: its goal, how far its tasks are, who is on it and what needs
 * attention. The whole card opens the swarm panel.
 */
export function SwarmTurnCardView({
	model,
	labels,
	onOpen,
	motionPaused = false,
	className,
}: SwarmTurnCardViewProps): JSX.Element {
	const roster = swarmRoster(model.workers);
	const ordered = [...roster.active, ...roster.retired];
	const shown = ordered.slice(0, SWARM_CARD_MAX_BEES);
	const hidden = ordered.length - shown.length;
	const tasks = model.tasks.filter((task) => task.status !== "cancelled");
	const progress = swarmTaskProgress(tasks);
	const colors = new Map(model.workers.map((worker) => [worker.id, swarmWorkerColor(worker.dispatchIndex)]));
	return (
		<SwarmMotionScope motionPaused={motionPaused} className={cn("[--swarm-surface:var(--card)]", className)}>
			<button
				type="button"
				onClick={onOpen}
				className="group flex w-full flex-col gap-2.5 rounded-xl bg-card px-3 py-2.5 text-left outline-none focus-visible:ring-2 focus-visible:ring-ring"
			>
				<span className="flex w-full items-start gap-3">
					<span
						data-card-goal
						className="line-clamp-2 min-w-0 flex-1 text-[14px] leading-5 font-semibold break-words text-foreground"
					>
						{model.goal ?? labels.cardTitle}
					</span>
					<span className="flex h-6 shrink-0 items-center gap-1 rounded-md bg-foreground/[0.06] px-2 text-[12px] font-medium text-foreground transition-colors group-hover:bg-foreground/[0.12]">
						{labels.openPanel}
						<span aria-hidden className="icon-[solar--arrow-right-up-linear] size-3" />
					</span>
				</span>
				{tasks.length > 0 ? (
					<span className="flex w-full items-center gap-2">
						<span aria-hidden className="flex min-w-0 flex-wrap gap-0.5">
							{tasks.map((task) => (
								<SwarmTaskCell
									key={task.id}
									status={task.status}
									color={(task.worker && colors.get(task.worker)) || SWARM_COORDINATOR_COLOR}
									className="size-4 text-foreground/25"
								/>
							))}
						</span>
						<span data-card-progress className="shrink-0 text-[12px] text-foreground tabular-nums">
							{labels.overview.done(progress.done, progress.total)}
						</span>
					</span>
				) : null}
				<span className="flex w-full items-center gap-1">
					{shown.map((worker) => {
						const text = swarmStatusText(worker, model.paused, labels);
						const state = visibleBeeState(worker, model.paused);
						return (
							<SwarmBeeTile
								key={worker.id}
								kind="worker"
								color={swarmWorkerColor(worker.dispatchIndex)}
								state={state === "retired" ? undefined : state}
								size={26}
								label={labels.beeName(memberDisplayName(worker.name), text.state, text.detail)}
							/>
						);
					})}
					{hidden > 0 ? (
						<span data-more className="text-[12px] text-muted-foreground tabular-nums">
							{labels.cardMore(hidden)}
						</span>
					) : null}
					<span className="ml-1.5 min-w-0 truncate text-[12px] text-muted-foreground">
						<span data-card-summary>{swarmCardSummary(model, labels)}</span>
						{model.excludesExternalCost ? ` · ${labels.excludesExternalCost}` : null}
					</span>
				</span>
			</button>
		</SwarmMotionScope>
	);
}
