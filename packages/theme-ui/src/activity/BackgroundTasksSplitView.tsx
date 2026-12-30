import { Button } from "@vetta-org/ui/button";
import { cn } from "@vetta-org/ui/utils";
import type { JSX, ReactNode } from "react";
import { BackgroundTaskBody, type BackgroundTaskStageViewLabels } from "./BackgroundTaskDetailParts";
import {
	BackgroundTaskKindBadge,
	BackgroundTaskStatusIndicator,
	BackgroundTasksTabPanelView,
	type BackgroundTasksTabPanelViewProps,
	type BackgroundWorkViewItem,
	backgroundWorkItemKey,
	isBackgroundWorkActive,
} from "./BackgroundTasksTabPanelView";
import { SPLIT_CARD_CLASS } from "./split-surface";

export interface BackgroundTasksSplitViewProps extends Omit<BackgroundTasksTabPanelViewProps, "selectedItemKey"> {
	/** Item shown on the right; the host keeps one selected whenever the list is not empty. */
	readonly selectedItem: BackgroundWorkViewItem | null;
	readonly outputText: string;
	readonly outputLoading: boolean;
	readonly detailLabels: BackgroundTaskStageViewLabels;
}

function MetaItem({ label, title, children }: { label: string; title?: string; children: ReactNode }): JSX.Element {
	return (
		<div className="flex min-w-0 items-baseline gap-1.5">
			<dt className="shrink-0 text-muted-foreground/60">{label}</dt>
			<dd className="truncate tabular-nums text-muted-foreground" title={title}>
				{children}
			</dd>
		</div>
	);
}

function TaskMeta({ item, labels }: { item: BackgroundWorkViewItem; labels: BackgroundTaskStageViewLabels }): JSX.Element {
	return (
		<dl className="flex min-w-0 flex-wrap gap-x-4 gap-y-1 text-[11px]">
			<MetaItem label={labels.duration}>{item.durationLabel}</MetaItem>
			{item.kind === "subagent" ? (
				<>
					{item.progressLabel ? <MetaItem label={labels.progress}>{item.progressLabel}</MetaItem> : null}
					{item.usageLabel ? (
						<MetaItem label={labels.usage} title={item.usageLabel}>
							{item.usageLabel}
						</MetaItem>
					) : null}
				</>
			) : item.kind === "mcp" ? (
				<MetaItem label={labels.server} title={item.serverName}>
					{item.serverName}
				</MetaItem>
			) : (
				<>
					{item.exitCode !== undefined ? <MetaItem label={labels.exitCode}>{item.exitCode}</MetaItem> : null}
					{item.processGroupId !== undefined ? (
						<MetaItem label={labels.processGroup}>{item.processGroupId}</MetaItem>
					) : null}
					{item.cwd ? (
						<MetaItem label={labels.cwd} title={item.cwd}>
							<span className="font-mono">{item.cwd}</span>
						</MetaItem>
					) : null}
				</>
			)}
		</dl>
	);
}

/**
 * Wide layout: the task list on the left, the selected task's command and full output on the right.
 * Switching tasks never leaves the page, unlike the stage dialog used where there is no room for both.
 */
export function BackgroundTasksSplitView({
	selectedItem: item,
	outputText,
	outputLoading,
	detailLabels: labels,
	...list
}: BackgroundTasksSplitViewProps): JSX.Element {
	if (!item) return <BackgroundTasksTabPanelView {...list} />;
	const itemKey = backgroundWorkItemKey(item);
	const title = item.kind === "subagent" ? item.taskName : item.kind === "mcp" ? item.toolName : item.id;
	return (
		<div className="flex min-h-0 min-w-0 flex-1 overflow-hidden">
			<div className="flex w-[clamp(260px,34%,380px)] shrink-0 flex-col">
				<BackgroundTasksTabPanelView {...list} selectedItemKey={itemKey} />
			</div>
			<section aria-label={title} className={cn("flex min-w-0 flex-1 flex-col gap-4 px-5 pt-4 pb-2", SPLIT_CARD_CLASS)}>
				<header className="flex shrink-0 flex-col gap-2">
					<div className="flex min-h-7 min-w-0 items-center gap-2">
						<BackgroundTaskKindBadge
							tone={item.kind === "subagent" || item.kind === "mcp" ? "primary" : "neutral"}
							title={item.kind === "subagent" || item.kind === "mcp" ? undefined : item.badgeTitle}
						>
							{item.kind === "subagent" ? item.agentType : item.kind === "mcp" ? "MCP" : (item.badgeLabel ?? "bash")}
						</BackgroundTaskKindBadge>
						<h3 className="min-w-0 truncate text-[14px] font-semibold text-foreground" title={title}>
							{title}
						</h3>
						<BackgroundTaskStatusIndicator
							status={item.status}
							label={item.statusLabel}
							className={item.statusClassName}
						/>
						<span className="flex-1" />
						{isBackgroundWorkActive(item) ? (
							<Button
								type="button"
								variant="ghost"
								size="xs"
								onClick={() => list.onStop(item.id, item.kind ?? "bash")}
								className="h-7 shrink-0 gap-1 rounded-lg bg-destructive/10 px-2.5 text-[12px] text-destructive hover:bg-destructive/15 hover:text-destructive"
							>
								<span aria-hidden className="icon-[solar--stop-circle-linear] h-3.5 w-3.5" />
								{labels.stop}
							</Button>
						) : null}
					</div>
					<TaskMeta item={item} labels={labels} />
				</header>
				{/* Keyed: scroll position and "follow the end" belong to one task's output. */}
				<BackgroundTaskBody
					key={itemKey}
					item={item}
					outputText={outputText}
					outputLoading={outputLoading}
					fill
					labels={labels}
				/>
			</section>
		</div>
	);
}
