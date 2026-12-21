import { cn } from "@shared/lib/utils";
import { memberDisplayName } from "@vetta-org/theme-ui/swarm";
import type { Landing } from "@vetta/runtime-swarm";
import { useState } from "react";
import { useTranslation } from "react-i18next";

export interface SwarmLandingLogProps {
	readonly landings: readonly Landing[];
	readonly busy: boolean;
	/** A swarm that has ended is only looked at: nothing can be undone or restored, and the log starts open. */
	readonly readOnly: boolean;
	readonly onUndo: (landingId: string) => void;
	readonly onRestore: (landingId: string) => void;
}

/**
 * Every landing and discard of this swarm, newest first. While the swarm runs a landing can be undone and
 * a discard restored; once it has ended the log only records them. A landing no verifier spoke about is
 * marked, never blocked.
 */
export function SwarmLandingLog({
	landings,
	busy,
	readOnly,
	onUndo,
	onRestore,
}: SwarmLandingLogProps): JSX.Element | null {
	const { t } = useTranslation("swarm");
	const [open, setOpen] = useState(readOnly);
	if (landings.length === 0) return null;
	const newestFirst = [...landings].sort((a, b) => b.at - a.at);
	return (
		<section className="shrink-0 px-[18px] pt-1 pb-3">
			<button
				type="button"
				aria-expanded={open}
				onClick={() => setOpen((value) => !value)}
				className="flex items-center gap-1 rounded-md py-1 text-[12px] text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
			>
				<span
					aria-hidden
					className={cn("icon-[solar--alt-arrow-right-linear] size-3 transition-transform", open && "rotate-90")}
				/>
				{t("landingLog.title", { count: landings.length })}
			</button>
			{open ? (
				<ul className="mt-1 flex max-h-48 flex-col gap-0.5 overflow-y-auto">
					{newestFirst.map((landing) => (
						<li
							key={landing.id}
							data-landing={landing.id}
							className="flex min-h-7 items-center gap-2 text-[12px] text-muted-foreground"
						>
							<span className="shrink-0 font-mono text-foreground">{memberDisplayName(landing.member)}</span>
							{landing.kind === "landed" ? (
								<>
									<span className="min-w-0 truncate" title={landing.files.join("\n")}>
										{t("landingLog.files", { count: landing.files.length })}
									</span>
									<span className={cn("shrink-0", !landing.verified && "text-amber-600 dark:text-amber-400")}>
										{landing.verified ? t("landingLog.verified") : t("landingLog.unverified")}
									</span>
								</>
							) : (
								<span className="min-w-0 truncate">{t("landingLog.discarded")}</span>
							)}
							<span className="ml-auto shrink-0">
								<LandingAction
									landing={landing}
									busy={busy}
									readOnly={readOnly}
									onUndo={onUndo}
									onRestore={onRestore}
								/>
							</span>
						</li>
					))}
				</ul>
			) : null}
		</section>
	);
}

function LandingAction({
	landing,
	busy,
	readOnly,
	onUndo,
	onRestore,
}: { readonly landing: Landing } & Omit<SwarmLandingLogProps, "landings">): JSX.Element | null {
	const { t } = useTranslation("swarm");
	const done = landing.kind === "landed" ? landing.status === "undone" : landing.status === "restored";
	if (done) return <span>{landing.kind === "landed" ? t("landingLog.undone") : t("landingLog.restored")}</span>;
	if (readOnly) return null;
	return (
		<button
			type="button"
			disabled={busy}
			onClick={() => (landing.kind === "landed" ? onUndo(landing.id) : onRestore(landing.id))}
			className="rounded-md px-1.5 py-0.5 text-foreground outline-none transition-colors hover:bg-foreground/[0.06] focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-40"
		>
			{landing.kind === "landed" ? t("landingLog.undo") : t("landingLog.restore")}
		</button>
	);
}
