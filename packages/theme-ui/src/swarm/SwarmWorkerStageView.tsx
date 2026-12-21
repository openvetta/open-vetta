import { Button } from "@vetta-org/ui/button";
import { Dialog } from "radix-ui";
import type { JSX, ReactNode } from "react";
import { StageDialogContent } from "../shared/StageDialogContent";
import { PixelBee } from "./PixelBee";
import { swarmWorkerColor } from "./pixel-bee-data";
import { memberDisplayName, type SwarmLabels, swarmStatusText } from "./swarm-labels";
import { SwarmMotionScope } from "./swarm-motion";
import { formatSwarmCost, type SwarmWorkerView, visibleBeeState } from "./swarm-view-model";

/** Where the worker writes: its own copy of the project, or the shared folder under write claims. */
export type SwarmWorkerCopyKind = "git-worktree" | "clone" | "claims";

export interface SwarmWorkerStageLabels {
	readonly eyebrow: string;
	/** The brief the coordinator gave it. */
	readonly brief: string;
	readonly noBrief: string;
	/** The model the worker runs on. */
	readonly model: string;
	readonly workingCopy: string;
	readonly copy: Readonly<Record<SwarmWorkerCopyKind, string>>;
	/** Read-only workers and verifiers write nothing, so they have no copy. */
	readonly noCopy: string;
	readonly changes: string;
	readonly noChanges: string;
	readonly cost: string;
	/** The secondary entry that leaves the stage for the full session page. */
	readonly openSession: string;
	readonly close: string;
}

export interface SwarmWorkerStageViewProps {
	readonly open: boolean;
	/** Null while the worker is not in the swarm view, e.g. an unknown name. */
	readonly worker: SwarmWorkerView | null;
	readonly brief: string | null;
	/** The model's name as the user knows it; null when the record does not say. */
	readonly model: string | null;
	readonly copy: SwarmWorkerCopyKind | null;
	/** The swarm-wide pause: every live worker is drawn paused. */
	readonly paused: boolean;
	/** The worker's record, rendered by the host (read-only, live while it works). */
	readonly transcript: ReactNode;
	readonly labels: SwarmLabels;
	readonly stageLabels: SwarmWorkerStageLabels;
	/** Omitted when the worker has no record file to open. */
	readonly onOpenSession?: () => void;
	readonly onClose: () => void;
}

/**
 * One worker's work on a stage: its record on the left, as the host renders it, and on the right what it
 * is doing: state, brief, todo progress, the model it runs on, the copy it writes in, what has not landed, and what it cost.
 * A worker that has retired, or a swarm that has ended, opens the same way.
 */
export function SwarmWorkerStageView({
	open,
	worker,
	brief,
	model,
	copy,
	paused,
	transcript,
	labels,
	stageLabels,
	onOpenSession,
	onClose,
}: SwarmWorkerStageViewProps): JSX.Element {
	return (
		<Dialog.Root open={open} onOpenChange={(next) => !next && onClose()}>
			{open && worker ? (
				<StageDialogContent
					closeLabel={stageLabels.close}
					onOpenAutoFocus={(event) => event.preventDefault()}
					artwork={
						<div
							data-swarm-worker-record={worker.id}
							className="flex h-[min(74vh,720px)] w-[min(760px,calc(100vw-64px))] min-w-0 flex-col overflow-hidden rounded-2xl bg-muted/50 p-3 dark:bg-white/[0.04]"
						>
							{transcript}
						</div>
					}
				>
					<WorkerSummary
						worker={worker}
						brief={brief}
						model={model}
						copy={copy}
						paused={paused}
						labels={labels}
						stageLabels={stageLabels}
						onOpenSession={onOpenSession}
					/>
				</StageDialogContent>
			) : null}
		</Dialog.Root>
	);
}

function WorkerSummary({
	worker,
	brief,
	model,
	copy,
	paused,
	labels,
	stageLabels,
	onOpenSession,
}: {
	readonly worker: SwarmWorkerView;
	readonly brief: string | null;
	readonly model: string | null;
	readonly copy: SwarmWorkerCopyKind | null;
	readonly paused: boolean;
	readonly labels: SwarmLabels;
	readonly stageLabels: SwarmWorkerStageLabels;
	readonly onOpenSession: (() => void) | undefined;
}): JSX.Element {
	const name = memberDisplayName(worker.name);
	const text = swarmStatusText(worker, paused, labels);
	const todo = worker.todo;
	const color = worker.status.kind === "retired" ? "var(--muted-foreground)" : swarmWorkerColor(worker.dispatchIndex);
	return (
		<SwarmMotionScope className="swarm-surface flex flex-col" data-swarm-worker-summary={worker.id}>
			<div className="text-[11px] font-medium tracking-[0.12em] text-muted-foreground uppercase">
				{stageLabels.eyebrow}
			</div>
			<div className="mt-3 flex items-center gap-2.5">
				<PixelBee
					kind="worker"
					color={swarmWorkerColor(worker.dispatchIndex)}
					state={visibleBeeState(worker, paused)}
					size={40}
					label={labels.beeName(name, text.state, text.detail)}
				/>
				<div className="min-w-0">
					<Dialog.Title className="truncate font-mono text-[18px] font-semibold text-foreground">{name}</Dialog.Title>
					<div className="truncate text-[12px] text-muted-foreground">{labels.workerKind[worker.kind]}</div>
				</div>
			</div>
			<Dialog.Description className="mt-3 text-[13px] leading-relaxed text-foreground">
				<span data-worker-status>{text.state}</span>
				{text.detail ? <span className="text-muted-foreground"> · {text.detail}</span> : null}
			</Dialog.Description>

			<div className="mt-5 text-[11px] font-medium tracking-[0.12em] text-muted-foreground uppercase">
				{stageLabels.brief}
			</div>
			<p
				data-worker-brief
				className="mt-1.5 max-h-40 overflow-y-auto text-[13px] leading-relaxed whitespace-pre-wrap text-foreground"
			>
				{brief ?? <span className="text-muted-foreground">{stageLabels.noBrief}</span>}
			</p>

			{todo && todo.total > 0 ? (
				<div className="mt-4">
					<div className="text-[12px] text-muted-foreground tabular-nums">{labels.todo(todo.done, todo.total)}</div>
					<div
						role="progressbar"
						aria-label={labels.todo(todo.done, todo.total)}
						aria-valuemin={0}
						aria-valuemax={todo.total}
						aria-valuenow={todo.done}
						className="relative mt-1.5 h-[3px] w-full overflow-hidden bg-foreground/[0.08]"
					>
						<i
							className="absolute inset-y-0 left-0 w-full origin-left"
							style={{ background: color, transform: `scaleX(${Math.min(1, todo.done / todo.total)})` }}
						/>
					</div>
				</div>
			) : null}

			<dl className="mt-5 flex flex-col gap-2 text-[13px]">
				{model ? (
					<SummaryRow label={stageLabels.model}>
						<span data-worker-model>{model}</span>
					</SummaryRow>
				) : null}
				<SummaryRow label={stageLabels.workingCopy}>
					{copy ? stageLabels.copy[copy] : stageLabels.noCopy}
				</SummaryRow>
				<SummaryRow label={stageLabels.changes}>
					<span data-worker-unlanded>
						{worker.unlandedFiles > 0 ? labels.unlanded(worker.unlandedFiles) : stageLabels.noChanges}
					</span>
				</SummaryRow>
				<SummaryRow label={stageLabels.cost}>{formatSwarmCost(worker.costUsd)}</SummaryRow>
			</dl>

			{onOpenSession ? (
				<Button variant="ghost" size="sm" className="mt-6 self-start" onClick={onOpenSession}>
					{stageLabels.openSession}
				</Button>
			) : null}
		</SwarmMotionScope>
	);
}

function SummaryRow({ label, children }: { readonly label: string; readonly children: ReactNode }): JSX.Element {
	return (
		<div className="flex flex-col gap-0.5">
			<dt className="text-[12px] text-muted-foreground">{label}</dt>
			<dd className="min-w-0 break-words font-medium text-foreground tabular-nums">{children}</dd>
		</div>
	);
}
