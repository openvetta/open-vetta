import { type CodemodeRun, formatCompactCount, scriptStats } from "@shared/conversation/codemode-runs";
import { ScrollFade, StageDialogContent } from "@vetta-org/theme-ui/shared";
import { Dialog } from "radix-ui";
import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { CodemodeCallRow } from "../blocks/tool-views/shared/CodemodeCallRow";
import { formatDurationCompact } from "../blocks/tool-views/shared/format";
import { CodemodeBadge } from "./CodemodeBadge";
import { CodemodeStateLabel } from "./CodemodeStateLabel";

/**
 * What one script did: the script itself, the calls it made, the error that stopped it and what the model got back.
 * The detail stage draws it in a scrolling column; an exported page draws it inline.
 */
export function CodemodeRunArtwork({ run }: { run: CodemodeRun }): JSX.Element {
	const { t } = useTranslation("chat");
	const finished = run.state !== "running";
	const script = run.code === null ? null : scriptStats(run.code);
	return (
		<div className="grid min-w-0 grid-cols-[minmax(0,1fr)] gap-6">
			{run.code !== null ? (
				<section className="grid min-w-0 gap-1.5">
					<div className="flex items-center gap-2 text-[11px] text-muted-foreground">
						<span className="font-medium">{t("codemodeView.script")}</span>
						<span className="tabular-nums text-muted-foreground/70">
							{script?.lines} {t("textPreview.lineUnit")} · {script?.chars} {t("textPreview.characterUnit")}
						</span>
					</div>
					<pre className="max-h-[360px] overflow-auto whitespace-pre-wrap break-words rounded-md bg-muted/40 p-3 font-mono text-[12px] leading-[1.55] text-foreground/80">
						{run.code.length > 0 ? run.code : t("textPreview.emptyLabel")}
					</pre>
				</section>
			) : null}
			{run.calls.length > 0 ? (
				<section className="grid min-w-0 grid-cols-[minmax(0,1fr)] gap-1">
					<div className="text-[11px] font-medium text-muted-foreground">{t("codemodeView.calls")}</div>
					{run.calls.map((call, index) => (
						<CodemodeCallRow key={`${index}-${call.toolName}`} call={call} />
					))}
				</section>
			) : finished && run.state !== "aborted" ? (
				<div className="text-[12px] text-muted-foreground/70">{t("codemodeView.noCalls")}</div>
			) : null}
			{run.error ? (
				<div className="text-[12px] text-destructive/80">
					<span className="font-medium">{t(`codemodeView.errorKind.${run.error.kind}`)}</span>
					<span>{`: ${run.error.message}`}</span>
				</div>
			) : null}
			{run.result !== undefined ? (
				<section className="grid min-w-0 gap-1.5">
					<div className="text-[11px] font-medium text-muted-foreground">{t("codemodeView.output")}</div>
					<pre className="max-h-[300px] overflow-auto whitespace-pre-wrap break-words text-[12px] leading-[1.55] text-muted-foreground">
						{run.result.trim().length > 0 ? run.result : t("codemodeView.noOutput")}
					</pre>
				</section>
			) : null}
		</div>
	);
}

function Fact({ label, children }: { label: string; children: ReactNode }): JSX.Element {
	return (
		<div className="flex items-baseline justify-between gap-3">
			<dt className="shrink-0 text-muted-foreground">{label}</dt>
			<dd className="truncate font-medium tabular-nums text-foreground">{children}</dd>
		</div>
	);
}

export interface CodemodeRunStageProps {
	readonly run: CodemodeRun;
	readonly open: boolean;
	readonly onOpenChange: (open: boolean) => void;
}

/** Full-window detail stage for one codemode call; the caller owns whether it is open. */
export function CodemodeRunStage({ run, open, onOpenChange }: CodemodeRunStageProps): JSX.Element {
	const { t } = useTranslation("chat");
	const chars = (count: number): string => t("codemodeStage.chars", { count, formatted: formatCompactCount(count) });
	return (
		<Dialog.Root open={open} onOpenChange={onOpenChange}>
			{open ? (
				<StageDialogContent
					closeLabel={t("codemodeStage.close")}
					onOpenAutoFocus={(event) => event.preventDefault()}
					artwork={
						<ScrollFade
							edges="both"
							fadeSize={24}
							className="max-h-[calc(100vh-112px)] w-[min(560px,calc(100vw-64px))] overflow-y-auto"
						>
							<div className="p-1">
								<CodemodeRunArtwork run={run} />
							</div>
						</ScrollFade>
					}
				>
					<Dialog.Title className="flex flex-wrap items-center gap-2 text-[20px] font-semibold text-foreground">
						Codemode
						<CodemodeBadge />
					</Dialog.Title>
					<Dialog.Description className="mt-2 text-[13px] leading-relaxed text-muted-foreground">
						{run.description || t("codemodeStage.fallbackDescription")}
					</Dialog.Description>
					<dl className="mt-6 flex flex-col gap-2.5 text-[12px]">
						<Fact label={t("codemodeStage.status")}>
							<CodemodeStateLabel state={run.state} />
						</Fact>
						<Fact label={t("codemodeStage.calls")}>{run.calls.length}</Fact>
						{run.durationMs !== null ? (
							<Fact label={t("codemodeStage.duration")}>{formatDurationCompact(run.durationMs)}</Fact>
						) : null}
						{run.toolOutputChars > 0 ? (
							<Fact label={t("codemodeStage.toolOutput")}>{chars(run.toolOutputChars)}</Fact>
						) : null}
						{run.result !== undefined ? (
							<Fact label={t("codemodeStage.returned")}>{chars(run.returnedChars)}</Fact>
						) : null}
					</dl>
				</StageDialogContent>
			) : null}
		</Dialog.Root>
	);
}
