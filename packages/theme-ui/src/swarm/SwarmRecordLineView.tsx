import { cn } from "@vetta-org/ui/utils";
import type { JSX } from "react";
import { SWARM_COORDINATOR_COLOR } from "./pixel-bee-data";
import { PixelBee } from "./PixelBee";
import type { SwarmLabels } from "./swarm-labels";
import { type SwarmTaskView, swarmTaskProgress } from "./swarm-view-model";

export interface SwarmRecordLineViewProps {
	readonly goal: string | null;
	readonly tasks: readonly Pick<SwarmTaskView, "status">[];
	readonly workers: number;
	readonly labels: SwarmLabels;
	/** Open this swarm in the activity panel. */
	readonly onOpen: () => void;
	readonly className?: string;
}

/** What an ended swarm leaves in the conversation: one line saying what it was for and how far it got. */
export function SwarmRecordLineView({
	goal,
	tasks,
	workers,
	labels,
	onOpen,
	className,
}: SwarmRecordLineViewProps): JSX.Element {
	const progress = swarmTaskProgress(tasks);
	const title = goal ?? labels.cardTitle;
	return (
		<button
			type="button"
			onClick={onOpen}
			title={title}
			className={cn(
				"group flex w-full items-center gap-2 rounded-lg bg-card px-3 py-2 text-left outline-none focus-visible:ring-2 focus-visible:ring-ring",
				className,
			)}
		>
			<PixelBee kind="queen" color={SWARM_COORDINATOR_COLOR} size={20} />
			<span data-record-goal className="min-w-0 flex-1 truncate text-[13px] leading-5 text-foreground">
				{title}
			</span>
			<span data-record-summary className="max-w-[50%] truncate text-[12px] text-muted-foreground tabular-nums">
				{progress.total > 0 ? `${labels.overview.done(progress.done, progress.total)} · ` : null}
				{labels.summaryEnded(workers)}
			</span>
			<span className="flex shrink-0 items-center gap-1 text-[12px] text-muted-foreground transition-colors group-hover:text-foreground">
				{labels.openPanel}
				<span aria-hidden className="icon-[solar--arrow-right-up-linear] size-3" />
			</span>
		</button>
	);
}
