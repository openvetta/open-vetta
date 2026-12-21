import { cn } from "@vetta-org/ui/utils";
import type { JSX } from "react";
import { PixelBee } from "./PixelBee";
import { swarmWorkerColor } from "./pixel-bee-data";
import { memberDisplayName, type SwarmLabels, swarmStatusText } from "./swarm-labels";
import { SwarmMotionScope } from "./swarm-motion";
import { formatSwarmCost, type SwarmViewModel, swarmCounts, swarmRoster, visibleBeeState } from "./swarm-view-model";

/** Bees shown on the card before the rest collapse into 「+N」. */
export const SWARM_CARD_MAX_BEES = 8;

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

export interface SwarmTimelineCardViewProps {
	readonly model: SwarmViewModel;
	readonly labels: SwarmLabels;
	/** Open the swarm tab of the activity panel. */
	readonly onOpen: () => void;
	/** Freeze the bees while the card is scrolled out of view. */
	readonly motionPaused?: boolean;
	readonly className?: string;
}

/** The swarm's single card in the conversation timeline: a row of bees in roster order and one summary line. */
export function SwarmTimelineCardView({
	model,
	labels,
	onOpen,
	motionPaused = false,
	className,
}: SwarmTimelineCardViewProps): JSX.Element {
	const roster = swarmRoster(model.workers);
	const ordered = [...roster.active, ...roster.retired];
	const shown = ordered.slice(0, SWARM_CARD_MAX_BEES);
	const hidden = ordered.length - shown.length;
	return (
		<SwarmMotionScope motionPaused={motionPaused} className={cn("swarm-surface", className)}>
			<button
				type="button"
				onClick={onOpen}
				aria-label={labels.openPanel}
				className="group flex w-full flex-col gap-1.5 rounded-xl py-1.5 text-left outline-none focus-visible:ring-2 focus-visible:ring-ring"
			>
				<span className="flex items-center gap-1.5">
					{shown.map((worker) => {
						const text = swarmStatusText(worker, model.paused, labels);
						return (
							<PixelBee
								key={worker.id}
								kind="worker"
								color={swarmWorkerColor(worker.dispatchIndex)}
								state={visibleBeeState(worker, model.paused)}
								size={28}
								label={labels.beeName(memberDisplayName(worker.name), text.state, text.detail)}
							/>
						);
					})}
					{hidden > 0 ? (
						<span data-more className="pl-0.5 text-[12px] font-medium text-muted-foreground tabular-nums">
							{labels.cardMore(hidden)}
						</span>
					) : null}
				</span>
				<span className="flex min-w-0 items-baseline gap-2 text-[12px] text-muted-foreground group-hover:text-foreground">
					<span data-card-summary className="truncate">
						{swarmCardSummary(model, labels)}
					</span>
					{model.excludesExternalCost ? (
						<span className="shrink-0 text-[11px] text-muted-foreground/70">{labels.excludesExternalCost}</span>
					) : null}
				</span>
			</button>
		</SwarmMotionScope>
	);
}
