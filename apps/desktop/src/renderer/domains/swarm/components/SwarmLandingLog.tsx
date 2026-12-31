import { cn } from "@shared/lib/utils";
import { ScrollArea } from "@vetta-org/theme-ui/shared/ScrollArea";
import { beeTextColor, memberDisplayName, SwarmBeeTile, swarmWorkerColor } from "@vetta-org/theme-ui/swarm";
import type { Landing } from "@vetta/runtime-swarm";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { swarmLandingVerdict } from "../swarm-view-model-mapping";

/** Files listed before the rest folds. */
const FILES_SHOWN = 4;

export interface SwarmLandingLogProps {
	readonly landings: readonly Landing[];
	/** Each worker's place in the palette, by name. */
	readonly colorIndexes: ReadonlyMap<string, number>;
	/** Opens one of a landing's files; the others can be stepped through from there. */
	readonly onOpenFile: (files: readonly string[], index: number) => void;
	readonly busy: boolean;
	/** A swarm that has ended is only looked at: nothing can be undone or restored. */
	readonly readOnly: boolean;
	readonly onUndo: (landingId: string) => void;
	readonly onRestore: (landingId: string) => void;
}

/**
 * Every landing and discard of this swarm, newest first. While the swarm runs a landing can be undone and
 * a discard restored; once it has ended the log only records them. A verifier's verdict is named when there
 * is one; most landings have none, which is nothing to warn about.
 */
export function SwarmLandingLog({ landings, ...row }: SwarmLandingLogProps): JSX.Element {
	const newestFirst = [...landings].sort((a, b) => b.at - a.at);
	return (
		<ScrollArea edges="none" revealOnHover className="min-h-0 flex-1">
			<ul data-landing-log className="flex flex-col gap-6 px-[18px] pt-5 pb-6">
				{newestFirst.map((landing) => (
					<LandingRow key={landing.id} landing={landing} {...row} />
				))}
			</ul>
		</ScrollArea>
	);
}

function LandingRow({
	landing,
	colorIndexes,
	onOpenFile,
	...action
}: { readonly landing: Landing } & Omit<SwarmLandingLogProps, "landings">): JSX.Element {
	const { t, i18n } = useTranslation("swarm");
	const color = swarmWorkerColor(colorIndexes.get(landing.member) ?? 0);
	const verdict = landing.kind === "landed" ? swarmLandingVerdict(landing) : "none";
	return (
		<li data-landing={landing.id} className="flex items-start gap-3">
			<SwarmBeeTile kind="worker" color={color} size={32} />
			<div className="min-w-0 flex-1">
				<div className="flex min-h-5 items-baseline gap-2">
					<span className="min-w-0 truncate text-[13px] font-semibold" style={{ color: beeTextColor(color) }}>
						{memberDisplayName(landing.member)}
					</span>
					<time className="shrink-0 text-[12px] text-muted-foreground tabular-nums">
						{new Date(landing.at).toLocaleTimeString(i18n.language, { hour: "2-digit", minute: "2-digit" })}
					</time>
					<span className="ml-auto shrink-0 text-[12px] text-muted-foreground">
						<LandingAction landing={landing} {...action} />
					</span>
				</div>
				<div className="text-[12px] leading-[18px] text-muted-foreground">
					{landing.kind === "landed" ? (
						<>
							{t("landingLog.files", { count: landing.files.length })}
							{verdict === "none" ? null : (
								<span
									data-verdict={verdict}
									className={
										verdict === "verified"
											? "text-emerald-700 dark:text-emerald-400"
											: "text-amber-700 dark:text-amber-400"
									}
								>
									{" · "}
									{t(verdict === "verified" ? "landingLog.verified" : "landingLog.outdated")}
								</span>
							)}
						</>
					) : (
						t("landingLog.discarded")
					)}
				</div>
				{landing.kind === "landed" ? (
					<LandingFiles files={landing.files} struck={landing.status === "undone"} onOpenFile={onOpenFile} />
				) : null}
			</div>
		</li>
	);
}

function LandingFiles({
	files,
	struck,
	onOpenFile,
}: {
	readonly files: readonly string[];
	readonly struck: boolean;
	readonly onOpenFile: SwarmLandingLogProps["onOpenFile"];
}): JSX.Element {
	const { t } = useTranslation("swarm");
	const [expanded, setExpanded] = useState(false);
	const shown = expanded ? files : files.slice(0, FILES_SHOWN);
	return (
		<div className="mt-1.5 flex flex-col items-start font-mono text-[12px] leading-5">
			{shown.map((file, index) => (
				<button
					key={file}
					type="button"
					title={file}
					onClick={() => onOpenFile(files, index)}
					className={cn(
						"max-w-full truncate text-left text-foreground/80 underline-offset-2 outline-none hover:text-foreground hover:underline focus-visible:underline",
						struck && "line-through",
					)}
				>
					{file}
				</button>
			))}
			{shown.length < files.length ? (
				<button
					type="button"
					onClick={() => setExpanded(true)}
					className="font-sans text-muted-foreground outline-none hover:text-foreground focus-visible:underline"
				>
					{t("landingLog.moreFiles", { count: files.length - shown.length })}
				</button>
			) : null}
		</div>
	);
}

function LandingAction({
	landing,
	busy,
	readOnly,
	onUndo,
	onRestore,
}: { readonly landing: Landing } & Omit<SwarmLandingLogProps, "landings" | "colorIndexes" | "onOpenFile">): JSX.Element | null {
	const { t } = useTranslation("swarm");
	const done = landing.kind === "landed" ? landing.status === "undone" : landing.status === "restored";
	if (done) return <span>{landing.kind === "landed" ? t("landingLog.undone") : t("landingLog.restored")}</span>;
	if (readOnly) return null;
	return (
		<button
			type="button"
			disabled={busy}
			onClick={() => (landing.kind === "landed" ? onUndo(landing.id) : onRestore(landing.id))}
			className="h-6 rounded-md bg-foreground/[0.06] px-2 text-foreground outline-none transition-colors hover:bg-foreground/[0.1] focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-40"
		>
			{landing.kind === "landed" ? t("landingLog.undo") : t("landingLog.restore")}
		</button>
	);
}
