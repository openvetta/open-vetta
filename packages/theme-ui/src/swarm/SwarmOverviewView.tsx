import { cn } from "@vetta-org/ui/utils";
import { type JSX, type ReactNode, useState } from "react";
import { ScrollFade } from "../shared/ScrollFade";
import { beeTextColor, SWARM_COORDINATOR_COLOR, swarmWorkerColor } from "./pixel-bee-data";
import { SwarmMarkdown } from "./SwarmMarkdown";
import { SwarmMemberStrip } from "./SwarmMemberStrip";
import { memberDisplayName, type SwarmLabels, swarmStatusText } from "./swarm-labels";
import {
	SWARM_COORDINATOR_ID,
	type SwarmMemberId,
	type SwarmTaskStatus,
	type SwarmViewModel,
	type SwarmWorkerView,
	swarmTaskProgress,
} from "./swarm-view-model";

export interface SwarmOverviewViewProps {
	readonly model: SwarmViewModel;
	readonly labels: SwarmLabels;
	/** The worker shown; null, the coordinator or an unknown id shows the whole swarm. */
	readonly selectedId: SwarmMemberId | null;
	readonly onSelectMember: (id: SwarmMemberId) => void;
	/** Opens a worker's record. */
	readonly onOpenWorker: (id: SwarmMemberId) => void;
	readonly className?: string;
}

/** What the swarm is for and how far it is: the team along the top, then the goal and tasks of the one picked. */
export function SwarmOverviewView({
	model,
	labels,
	selectedId,
	onSelectMember,
	onOpenWorker,
	className,
}: SwarmOverviewViewProps): JSX.Element {
	const worker = model.workers.find((candidate) => candidate.id === selectedId) ?? null;
	return (
		<div className={cn("swarm-surface flex min-h-0 flex-1 flex-col", className)}>
			<SwarmMemberStrip
				model={model}
				labels={labels}
				selectedId={worker?.id ?? SWARM_COORDINATOR_ID}
				onSelect={onSelectMember}
			/>
			<ScrollFade
				key={worker?.id ?? SWARM_COORDINATOR_ID}
				edges="both"
				fadeSize={20}
				data-swarm-overview={worker?.id ?? SWARM_COORDINATOR_ID}
				className="flex min-h-0 flex-1 flex-col gap-7 overflow-y-auto px-[18px] pt-3 pb-5"
			>
				{worker ? (
					<WorkerOverview worker={worker} model={model} labels={labels} onOpenWorker={onOpenWorker} />
				) : (
					<WholeSwarm model={model} labels={labels} onSelectMember={onSelectMember} />
				)}
			</ScrollFade>
		</div>
	);
}

function WholeSwarm({
	model,
	labels,
	onSelectMember,
}: {
	readonly model: SwarmViewModel;
	readonly labels: SwarmLabels;
	readonly onSelectMember: (id: SwarmMemberId) => void;
}): JSX.Element {
	const workersById = new Map(model.workers.map((worker) => [worker.id, worker]));
	return (
		<>
			<Section title={labels.overview.goal}>
				{model.goal ? (
					<p data-swarm-goal className="text-[15px] leading-relaxed font-medium break-words text-foreground">
						{model.goal}
					</p>
				) : (
					<Muted>{labels.overview.noGoal}</Muted>
				)}
			</Section>
			<TaskSection
				title={labels.overview.tasks}
				labels={labels}
				empty={labels.overview.noTasks}
				items={model.tasks.map((task) => {
					const owner = task.worker ? workersById.get(task.worker) : undefined;
					return {
						key: task.id,
						title: task.title,
						status: task.status,
						color: owner ? swarmWorkerColor(owner.dispatchIndex) : SWARM_COORDINATOR_COLOR,
						...(owner ? { owner: memberDisplayName(owner.name), onSelect: () => onSelectMember(owner.id) } : {}),
					};
				})}
			/>
		</>
	);
}

function WorkerOverview({
	worker,
	model,
	labels,
	onOpenWorker,
}: {
	readonly worker: SwarmWorkerView;
	readonly model: SwarmViewModel;
	readonly labels: SwarmLabels;
	readonly onOpenWorker: (id: SwarmMemberId) => void;
}): JSX.Element {
	const [expanded, setExpanded] = useState(false);
	const color = swarmWorkerColor(worker.dispatchIndex);
	const status = swarmStatusText(worker, model.paused, labels);
	const tasks = model.tasks.filter((task) => task.worker === worker.id);
	return (
		<>
			<div className="flex items-baseline gap-2 text-[13px]">
				<span className="min-w-0 truncate font-mono font-semibold" style={{ color: beeTextColor(color) }}>
					{memberDisplayName(worker.name)}
				</span>
				<span className="min-w-0 flex-1 truncate text-[12px] text-muted-foreground">
					{status.detail ? `${status.state} · ${status.detail}` : status.state}
				</span>
				<button
					type="button"
					data-open-record
					onClick={() => onOpenWorker(worker.id)}
					className="shrink-0 text-[12px] text-muted-foreground outline-none hover:text-foreground focus-visible:underline"
				>
					{labels.overview.openRecord}
				</button>
			</div>
			<Section title={labels.overview.goal}>
				{worker.title ? (
					<p data-swarm-goal className="mb-2 text-[15px] leading-relaxed font-medium break-words text-foreground">
						{worker.title}
					</p>
				) : null}
				{worker.brief ? (
					<SwarmMarkdown
						text={worker.brief}
						labels={labels}
						expanded={expanded}
						onToggle={() => setExpanded((current) => !current)}
					/>
				) : worker.title ? null : (
					<Muted>{labels.overview.noGoal}</Muted>
				)}
			</Section>
			<TaskSection
				title={labels.overview.tasks}
				labels={labels}
				empty={labels.overview.noTasks}
				items={tasks.map((task) => ({ key: task.id, title: task.title, status: task.status, color }))}
			/>
			{worker.todo ? (
				<TaskSection
					title={labels.overview.steps}
					labels={labels}
					// Records from before items were kept have the counts alone.
					progress={worker.todo}
					items={worker.todos.map((todo, index) => ({ key: index, title: todo.content, status: todo.status, color }))}
				/>
			) : null}
		</>
	);
}

function Section({
	title,
	aside,
	children,
}: {
	readonly title: string;
	readonly aside?: string;
	readonly children: ReactNode;
}): JSX.Element {
	return (
		<section className="flex min-w-0 flex-col">
			<div className="mb-2 flex items-baseline justify-between gap-3">
				<h3 className="text-[12px] font-medium text-muted-foreground">{title}</h3>
				{aside ? <span className="text-[12px] text-foreground tabular-nums">{aside}</span> : null}
			</div>
			{children}
		</section>
	);
}

const Muted = ({ children }: { readonly children: ReactNode }): JSX.Element => (
	<p className="text-[13px] text-muted-foreground">{children}</p>
);

interface TaskItem {
	readonly key: number;
	readonly title: string;
	readonly status: SwarmTaskStatus;
	/** Its worker's bee colour. */
	readonly color: string;
	readonly owner?: string;
	readonly onSelect?: () => void;
}

/** 「已完成 1 / 3」, a bar with one segment per task in its worker's colour, then the tasks. */
function TaskSection({
	title,
	labels,
	items,
	progress = swarmTaskProgress(items),
	empty,
}: {
	readonly title: string;
	readonly labels: SwarmLabels;
	readonly items: readonly TaskItem[];
	readonly progress?: { readonly done: number; readonly total: number };
	readonly empty?: string;
}): JSX.Element {
	if (progress.total === 0 && items.length === 0) {
		return (
			<Section title={title}>
				<Muted>{empty}</Muted>
			</Section>
		);
	}
	return (
		<Section title={title} aside={labels.overview.done(progress.done, progress.total)}>
			{items.length > 0 ? (
				<>
					<div aria-hidden className="mb-2.5 flex gap-[3px]">
						{items
							.filter((item) => item.status !== "cancelled")
							.map((item) => (
								<i
									key={item.key}
									className="h-1 min-w-0 flex-1 bg-foreground/[0.08]"
									style={
										item.status === "done"
											? { background: item.color }
											: item.status === "in_progress"
												? { background: `color-mix(in srgb, ${item.color} 35%, transparent)` }
												: undefined
									}
								/>
							))}
					</div>
					<ul className="-mx-2 flex flex-col">
						{items.map((item) => (
							<li key={item.key} data-task={item.key} data-task-status={item.status}>
								<TaskRow item={item} labels={labels} />
							</li>
						))}
					</ul>
				</>
			) : null}
		</Section>
	);
}

const TASK_ICON: Readonly<Record<SwarmTaskStatus, string>> = {
	pending: "icon-[solar--record-linear]",
	in_progress: "icon-[solar--record-circle-linear]",
	done: "icon-[solar--check-circle-bold]",
	cancelled: "icon-[solar--minus-circle-linear]",
};

function TaskRow({ item, labels }: { readonly item: TaskItem; readonly labels: SwarmLabels }): JSX.Element {
	const live = item.status === "done" || item.status === "in_progress";
	const content = (
		<>
			<span
				role="img"
				aria-label={labels.overview.taskStatus[item.status]}
				title={labels.overview.taskStatus[item.status]}
				className={cn(TASK_ICON[item.status], "mt-0.5 size-4 shrink-0 text-muted-foreground/50")}
				style={live ? { color: beeTextColor(item.color) } : undefined}
			/>
			<span
				className={cn(
					"min-w-0 flex-1 text-[13px] leading-5 break-words",
					item.status === "in_progress" || item.status === "pending" ? "text-foreground" : "text-muted-foreground",
					item.status === "cancelled" && "line-through",
				)}
			>
				{item.title}
			</span>
			{item.owner ? (
				<span
					className="max-w-[40%] shrink-0 truncate font-mono text-[12px] leading-5"
					style={{ color: beeTextColor(item.color) }}
				>
					{item.owner}
				</span>
			) : null}
		</>
	);
	const className = "flex w-full items-start gap-2 rounded-lg px-2 py-1.5 text-left";
	return item.onSelect ? (
		<button
			type="button"
			onClick={item.onSelect}
			className={cn(className, "outline-none transition-colors hover:bg-foreground/[0.04] focus-visible:bg-foreground/[0.04]")}
		>
			{content}
		</button>
	) : (
		<div className={className}>{content}</div>
	);
}
