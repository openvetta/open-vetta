import {
	type CodemodeRun,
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
import { formatDurationCompact } from "../components/blocks/tool-views/shared/format";
import { CodemodeBadge } from "../components/codemode/CodemodeBadge";
import { CodemodeRunStage } from "../components/codemode/CodemodeRunStage";
import { CodemodeStateLabel } from "../components/codemode/CodemodeStateLabel";

/** Past this many runs the card lists the first few and folds the rest behind one row. */
const FOLD_ABOVE = 4;
const FOLDED_SHOWN = 3;

/** The codemode runs of the latest turn; stays the same array while unrelated text streams in. */
const latestCodemodeRunsAtom = selectAtom(
	conversationFeedAtom,
	(feed) => collectLatestTurnRuns(feed.items),
	sameCodemodeRuns,
);

function RunRow({ run, index, onOpen }: { run: CodemodeRun; index: number; onOpen: () => void }): JSX.Element {
	const { t } = useTranslation("chat");
	return (
		<button
			type="button"
			aria-haspopup="dialog"
			onClick={onOpen}
			className="flex w-full min-w-0 items-center gap-2 rounded-md px-1 py-1 text-left outline-none transition-colors hover:bg-accent/40 focus-visible:bg-accent/40"
		>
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
			<CodemodeStateLabel state={run.state} className="shrink-0 text-[11px]" />
		</button>
	);
}

/** Visual body of the card; takes the runs as data so it can be drawn without a conversation. Flat: whitespace is the only separator. */
export function CodemodeTurnCardView({ runs }: { runs: readonly CodemodeRun[] }): JSX.Element | null {
	const { t } = useTranslation("chat");
	const [openId, setOpenId] = useState<string | null>(null);
	const [showAll, setShowAll] = useState(false);
	if (runs.length === 0) return null;

	const totals = totalCodemodeRuns(runs);
	const folded = runs.length > FOLD_ABOVE && !showAll;
	const visible = folded ? runs.slice(0, FOLDED_SHOWN) : runs;
	const openRun = runs.find((run) => run.id === openId);
	const stats = [
		t("codemodeTurn.scripts", { count: totals.scripts }),
		t("codemodeTurn.calls", { count: totals.calls }),
		...(totals.durationMs > 0 ? [formatDurationCompact(totals.durationMs)] : []),
	].join(" · ");

	return (
		<div className="py-1 text-[12px]">
			<div className="flex items-center gap-2 px-1 py-0.5">
				<span className="icon-[solar--code-linear] size-3.5 shrink-0 text-muted-foreground" aria-hidden />
				<span className="font-mono font-medium text-foreground">Codemode</span>
				<CodemodeBadge />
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
			<div className="mt-3 flex flex-col">
				{visible.map((run, index) => (
					<RunRow key={run.id} run={run} index={index} onOpen={() => setOpenId(run.id)} />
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
			{openRun ? <CodemodeRunStage run={openRun} open onOpenChange={(open) => !open && setOpenId(null)} /> : null}
		</div>
	);
}

/** Turn card under the latest turn: every codemode script it ran, whether it is still running or already done. */
export const CodemodeTurnCard = memo(function CodemodeTurnCard(): JSX.Element | null {
	const runs = useAtomValue(latestCodemodeRunsAtom);
	return <CodemodeTurnCardView runs={runs} />;
});
