import {
	type CodemodeRun,
	type CodemodeRunState,
	collectLatestTurnRuns,
	formatCompactCount,
	sameCodemodeRuns,
	totalCodemodeRuns,
} from "@shared/conversation/codemode-runs";
import { conversationFeedAtom } from "@shared/store/chat-atoms";
import { useAtomValue } from "jotai";
import { selectAtom } from "jotai/utils";
import { memo, useState } from "react";
import { useTranslation } from "react-i18next";
import { CodemodeCallRow } from "../components/blocks/tool-views/shared/CodemodeCallRow";
import { formatDurationCompact } from "../components/blocks/tool-views/shared/format";

/** Past this many runs the card lists the first few and folds the rest behind one row. */
const FOLD_ABOVE = 4;
const FOLDED_SHOWN = 3;

/** Amber hatch for the experimental badge; the same stripe the storage bar uses, tinted for a small flat block. */
const BADGE_HATCH = "repeating-linear-gradient(135deg, rgb(245 158 11 / 0.22) 0 2px, transparent 2px 6px)";

const STATE_COLOR: Record<CodemodeRunState, string> = {
	running: "text-amber-500/90",
	ok: "text-emerald-500/80",
	failed: "text-destructive/80",
	timeout: "text-amber-500/90",
	aborted: "text-muted-foreground/70",
};

/** The codemode runs of the latest turn; stays the same array while unrelated text streams in. */
const latestCodemodeRunsAtom = selectAtom(
	conversationFeedAtom,
	(feed) => collectLatestTurnRuns(feed.items),
	sameCodemodeRuns,
);

function RunRow({
	run,
	index,
	open,
	onToggle,
}: {
	run: CodemodeRun;
	index: number;
	open: boolean;
	onToggle: () => void;
}): JSX.Element {
	const { t } = useTranslation("chat");
	const hasBody = run.calls.length > 0 || run.error !== undefined;
	return (
		<div className="min-w-0">
			<button
				type="button"
				aria-expanded={open}
				onClick={onToggle}
				className="flex w-full min-w-0 items-center gap-2 rounded-md px-1 py-1 text-left transition-colors hover:bg-accent/40"
			>
				<span
					className={`${open ? "icon-[mdi--chevron-down]" : "icon-[mdi--chevron-right]"} size-3.5 shrink-0 text-muted-foreground/50`}
					aria-hidden
				/>
				<span className="w-3 shrink-0 text-right font-mono text-[11px] tabular-nums text-muted-foreground/50">{index + 1}</span>
				<span className="min-w-0 flex-1 truncate text-foreground/80" title={run.title || undefined}>
					{run.title || t("codemodeTurn.untitled")}
				</span>
				{run.state !== "running" ? (
					<span className="shrink-0 text-[11px] tabular-nums text-muted-foreground/60">
						{t("codemodeTurn.calls", { count: run.calls.length })}
					</span>
				) : null}
				{run.durationMs !== null ? (
					<span className="shrink-0 text-[11px] tabular-nums text-muted-foreground/50">{formatDurationCompact(run.durationMs)}</span>
				) : null}
				<span className={`shrink-0 text-[11px] font-medium ${STATE_COLOR[run.state]}`}>{t(`codemodeTurn.state.${run.state}`)}</span>
			</button>
			{open && hasBody ? (
				<div className="ml-[34px] mr-1 grid grid-cols-[minmax(0,1fr)] gap-0.5 pb-1.5">
					{run.calls.map((call, callIndex) => (
						<CodemodeCallRow key={`${callIndex}-${call.toolName}`} call={call} />
					))}
					{run.error ? (
						<div className="text-[11px] text-destructive/70">
							<span className="font-medium">{t(`codemodeView.errorKind.${run.error.kind}`)}</span>
							<span>{`: ${run.error.message}`}</span>
						</div>
					) : null}
				</div>
			) : null}
		</div>
	);
}

/** Visual body of the card; takes the runs as data so it can be drawn without a conversation. */
export function CodemodeTurnCardView({ runs }: { runs: readonly CodemodeRun[] }): JSX.Element | null {
	const { t } = useTranslation("chat");
	// A choice the user made wins; until then a failed run or the only run is open.
	const [chosen, setChosen] = useState<Readonly<Record<string, boolean>>>({});
	const [showAll, setShowAll] = useState(false);
	if (runs.length === 0) return null;

	const totals = totalCodemodeRuns(runs);
	const folded = runs.length > FOLD_ABOVE && !showAll;
	const visible = folded ? runs.slice(0, FOLDED_SHOWN) : runs;
	const isOpen = (run: CodemodeRun): boolean => chosen[run.id] ?? (runs.length === 1 || run.state === "failed");
	const stats = [
		t("codemodeTurn.scripts", { count: totals.scripts }),
		t("codemodeTurn.calls", { count: totals.calls }),
		...(totals.durationMs > 0 ? [formatDurationCompact(totals.durationMs)] : []),
	].join(" · ");

	return (
		<div className="rounded-lg border border-border/60 bg-card/60 p-2 text-[12px]">
			<div className="flex items-center gap-2 px-1 py-0.5">
				<span className="icon-[solar--code-linear] size-3.5 shrink-0 text-muted-foreground" aria-hidden />
				<span className="font-mono font-medium text-foreground">Codemode</span>
				<span
					className="shrink-0 bg-amber-500/10 px-1.5 py-px text-[9px] font-medium uppercase tracking-wider text-amber-600 dark:text-amber-400"
					style={{ backgroundImage: BADGE_HATCH }}
				>
					{t("codemodeTurn.badge")}
				</span>
				<span className="ml-auto shrink-0 text-[11px] tabular-nums text-muted-foreground">{stats}</span>
			</div>
			{totals.toolOutputChars > 0 ? (
				<div className="px-1 pt-0.5 text-[11px] text-muted-foreground/70">
					{t("codemodeTurn.value", {
						raw: formatCompactCount(totals.toolOutputChars),
						kept: formatCompactCount(totals.returnedChars),
					})}
				</div>
			) : null}
			<div className="mt-1.5 flex flex-col">
				{visible.map((run, index) => (
					<RunRow
						key={run.id}
						run={run}
						index={index}
						open={isOpen(run)}
						onToggle={() => setChosen((previous) => ({ ...previous, [run.id]: !isOpen(run) }))}
					/>
				))}
				{folded ? (
					<button
						type="button"
						onClick={() => setShowAll(true)}
						className="rounded-md px-1 py-1 text-left text-muted-foreground transition-colors hover:bg-accent/40 hover:text-foreground"
					>
						{t("codemodeTurn.showRest", { count: runs.length - FOLDED_SHOWN })}
					</button>
				) : null}
			</div>
		</div>
	);
}

/** Turn card under the latest turn: every codemode script it ran, whether it is still running or already done. */
export const CodemodeTurnCard = memo(function CodemodeTurnCard(): JSX.Element | null {
	const runs = useAtomValue(latestCodemodeRunsAtom);
	return <CodemodeTurnCardView runs={runs} />;
});
