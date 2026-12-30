import { Button } from "@vetta-org/ui/button";
import { Dialog } from "radix-ui";
import type { JSX } from "react";
import { StageDialogContent } from "../shared/StageDialogContent";
import { BackgroundTaskBody, type BackgroundTaskStageViewLabels, Fact } from "./BackgroundTaskDetailParts";
import {
	BackgroundTaskKindBadge,
	BackgroundTaskStatusIndicator,
	type BackgroundWorkViewItem,
	isBackgroundWorkActive,
} from "./BackgroundTasksTabPanelView";

export {
	BACKGROUND_OUTPUT_MAX_SEGMENT_CHARS,
	BACKGROUND_OUTPUT_VIRTUALIZE_THRESHOLD,
	type BackgroundTaskStageViewLabels,
	countOutputLines,
	splitOutputIntoDisplayLines,
} from "./BackgroundTaskDetailParts";

export interface BackgroundTaskStageViewProps {
	readonly item: BackgroundWorkViewItem | null;
	/** Full execution output text for the selected item (loaded on demand for bash tasks). */
	readonly outputText: string;
	/** True while the initial full output read is still in flight. */
	readonly outputLoading?: boolean;
	readonly labels: BackgroundTaskStageViewLabels;
	readonly onClose: () => void;
	readonly onStop: (id: string, kind: "bash" | "subagent" | "mcp") => void;
}

/**
 * Full-window stage dialog for inspecting one background task, modeled after `CodemodeRunStage`.
 * Displays full execution output with virtualized scrolling on the left and structured metadata on the right.
 */
export function BackgroundTaskStageView({
	item,
	outputText,
	outputLoading = false,
	labels,
	onClose,
	onStop,
}: BackgroundTaskStageViewProps): JSX.Element {
	const open = item !== null;
	const active = item !== null && isBackgroundWorkActive(item);

	return (
		<Dialog.Root
			open={open}
			onOpenChange={(nextOpen) => {
				if (!nextOpen) onClose();
			}}
		>
			{item ? (
				<StageDialogContent
					closeLabel={labels.close}
					onOpenAutoFocus={(event) => event.preventDefault()}
					artwork={
						<div className="flex max-h-[calc(100vh-112px)] w-[min(680px,calc(100vw-64px))] flex-col gap-5">
							<BackgroundTaskBody
								item={item}
								outputText={outputText}
								outputLoading={outputLoading}
								labels={labels}
							/>
						</div>
					}
				>
					<Dialog.Title className="flex flex-wrap items-center gap-2 text-[20px] font-semibold text-foreground">
						<span className="min-w-0 break-all">
							{item.kind === "subagent" ? item.taskName : item.kind === "mcp" ? item.toolName : item.id}
						</span>
						{item.kind === "subagent" ? (
							<BackgroundTaskKindBadge tone="primary">{item.agentType}</BackgroundTaskKindBadge>
						) : item.kind === "mcp" ? (
							<BackgroundTaskKindBadge tone="primary">MCP</BackgroundTaskKindBadge>
						) : (
							<BackgroundTaskKindBadge tone="neutral" title={item.badgeTitle}>
								{item.badgeLabel ?? "bash"}
							</BackgroundTaskKindBadge>
						)}
					</Dialog.Title>
					<Dialog.Description className="mt-2 break-words text-[13px] leading-relaxed text-muted-foreground">
						{item.kind === "subagent"
							? item.path
							: item.kind === "mcp"
								? `${item.serverName} · ${labels.mcpDescription}`
								: item.badgeLabel
									? labels.detachedDescription
									: labels.bashDescription}
					</Dialog.Description>
					<dl className="mt-6 flex flex-col gap-2.5 text-[12px]">
						<Fact label={labels.status}>
							<BackgroundTaskStatusIndicator
								status={item.status}
								label={item.statusLabel}
								className={item.statusClassName}
							/>
						</Fact>
						<Fact label={labels.duration}>{item.durationLabel}</Fact>
						{item.kind === "subagent" ? (
							<>
								{item.progressLabel ? <Fact label={labels.progress}>{item.progressLabel}</Fact> : null}
								{item.usageLabel ? <Fact label={labels.usage} title={item.usageLabel}>{item.usageLabel}</Fact> : null}
							</>
						) : item.kind === "mcp" ? (
							<>
								<Fact label={labels.server} title={item.serverName}>{item.serverName}</Fact>
								<Fact label={labels.tool} title={item.toolName}>{item.toolName}</Fact>
							</>
						) : (
							<>
								{item.exitCode !== undefined ? <Fact label={labels.exitCode}>{item.exitCode}</Fact> : null}
								{item.cwd ? (
									<Fact label={labels.cwd} title={item.cwd}>
										<span className="font-mono text-[11px]">{item.cwd}</span>
									</Fact>
								) : null}
								{item.processGroupId !== undefined ? (
									<Fact label={labels.processGroup}>{item.processGroupId}</Fact>
								) : null}
							</>
						)}
					</dl>
					{active ? (
						<div className="mt-6">
							<Button
								type="button"
								variant="outline"
								size="sm"
								onClick={() => onStop(item.id, item.kind ?? "bash")}
								className="w-full justify-center gap-1.5 text-destructive hover:bg-destructive/10 hover:text-destructive"
							>
								<span className="icon-[solar--stop-circle-linear] h-3.5 w-3.5" />
								<span>{labels.stop}</span>
							</Button>
						</div>
					) : null}
				</StageDialogContent>
			) : null}
		</Dialog.Root>
	);
}
