import { cn } from "@vetta-org/ui/utils";
import { type JSX, useEffect, useMemo, useState } from "react";
import { ScrollFade } from "../shared/ScrollFade";
import { PixelBee } from "./PixelBee";
import { SWARM_COORDINATOR_COLOR, swarmWorkerColor } from "./pixel-bee-data";
import { memberDisplayName, type SwarmLabels, swarmStatusText } from "./swarm-labels";
import {
	coordinatorBeeState,
	SWARM_COORDINATOR_ID,
	type SwarmMemberId,
	type SwarmViewModel,
	type SwarmWorkerView,
	visibleBeeState,
} from "./swarm-view-model";

/** Live workers in the order they were dispatched, then retired ones, so a state change never reorders the row. */
function stripOrder(workers: readonly SwarmWorkerView[]): SwarmWorkerView[] {
	const byDispatch = [...workers].sort((a, b) => a.dispatchIndex - b.dispatchIndex);
	return [
		...byDispatch.filter((worker) => worker.status.kind !== "retired"),
		...byDispatch.filter((worker) => worker.status.kind === "retired"),
	];
}

/**
 * The team as a row of avatars to pick from: the whole swarm first, then every worker with its state under its name.
 * It scrolls sideways without a scrollbar: the edges fade while more lies beyond, and the wheel scrolls it.
 */
export function SwarmMemberStrip({
	model,
	labels,
	selectedId,
	onSelect,
}: {
	readonly model: SwarmViewModel;
	readonly labels: SwarmLabels;
	/** A worker's id; the coordinator's stands for the whole swarm. */
	readonly selectedId: SwarmMemberId;
	readonly onSelect: (id: SwarmMemberId) => void;
}): JSX.Element {
	const [row, setRow] = useState<HTMLDivElement | null>(null);
	const workers = useMemo(() => stripOrder(model.workers), [model.workers]);

	// A vertical wheel moves the row sideways; once it cannot scroll, the wheel goes back to the page.
	useEffect(() => {
		if (!row) return;
		const onWheel = (event: WheelEvent) => {
			if (Math.abs(event.deltaY) <= Math.abs(event.deltaX)) return;
			const max = row.scrollWidth - row.clientWidth;
			if (max <= 0) return;
			const next = Math.min(max, Math.max(0, row.scrollLeft + event.deltaY));
			if (next === row.scrollLeft) return;
			event.preventDefault();
			row.scrollLeft = next;
		};
		row.addEventListener("wheel", onWheel, { passive: false });
		return () => row.removeEventListener("wheel", onWheel);
	}, [row]);

	const queenState = coordinatorBeeState(model.coordinator, model.paused);
	const queenStatus = model.paused ? labels.state.paused : labels.coordinatorState[model.coordinator.state];
	return (
		<ScrollFade
			axis="x"
			edges="both"
			fadeSize={24}
			onScrollRef={setRow}
			role="group"
			aria-label={labels.overview.team}
			data-member-strip
			className="flex shrink-0 gap-1 overflow-x-auto px-3 pt-1 pb-2.5 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
		>
			<button
				type="button"
				data-member={SWARM_COORDINATOR_ID}
				data-state={queenState}
				aria-pressed={selectedId === SWARM_COORDINATOR_ID}
				onClick={() => onSelect(SWARM_COORDINATOR_ID)}
				className={avatarClass(selectedId === SWARM_COORDINATOR_ID)}
			>
				<PixelBee
					kind="queen"
					color={SWARM_COORDINATOR_COLOR}
					state={queenState}
					size={30}
					label={labels.beeName(labels.coordinator, queenStatus, null)}
				/>
				<span className={AVATAR_NAME_CLASS}>{labels.overview.all}</span>
				<span data-status-text className={AVATAR_STATUS_CLASS}>
					{queenStatus}
				</span>
			</button>
			{workers.map((worker) => (
				<WorkerAvatar
					key={worker.id}
					worker={worker}
					paused={model.paused}
					labels={labels}
					selected={worker.id === selectedId}
					onSelect={onSelect}
				/>
			))}
		</ScrollFade>
	);
}

const avatarClass = (selected: boolean) =>
	cn(
		"flex w-[68px] shrink-0 flex-col items-center gap-0.5 rounded-lg px-1 pt-1.5 pb-1 text-center outline-none transition-colors",
		selected ? "bg-foreground/[0.07]" : "hover:bg-foreground/[0.04] focus-visible:bg-foreground/[0.04]",
	);
const AVATAR_NAME_CLASS = "mt-0.5 w-full truncate font-mono text-[11px] font-medium text-foreground";
const AVATAR_STATUS_CLASS = "w-full truncate text-[10.5px] text-muted-foreground";

function WorkerAvatar({
	worker,
	paused,
	labels,
	selected,
	onSelect,
}: {
	readonly worker: SwarmWorkerView;
	readonly paused: boolean;
	readonly labels: SwarmLabels;
	readonly selected: boolean;
	readonly onSelect: (id: SwarmMemberId) => void;
}): JSX.Element {
	const state = visibleBeeState(worker, paused);
	const text = swarmStatusText(worker, paused, labels);
	const name = memberDisplayName(worker.name);
	const description = labels.beeName(name, text.state, text.detail);
	return (
		<button
			type="button"
			data-worker={worker.id}
			data-state={state}
			title={description}
			aria-pressed={selected}
			onClick={() => onSelect(worker.id)}
			className={cn(avatarClass(selected), state === "retired" && !selected && "opacity-60")}
		>
			<PixelBee kind="worker" color={swarmWorkerColor(worker.dispatchIndex)} state={state} size={30} label={description} />
			<span className={AVATAR_NAME_CLASS}>{name}</span>
			<span
				data-status-text
				className={cn(AVATAR_STATUS_CLASS, state === "blocked" && "text-destructive")}
			>
				{text.state}
			</span>
		</button>
	);
}
