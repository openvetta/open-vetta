import type { CodingAgentEarlierSwarm } from "@vetta/coding-agent/session-extensions";
import { useTranslation } from "react-i18next";

export interface SwarmSwitcherProps {
	readonly latestId: string;
	readonly latestStartedAt: number;
	/** Swarms before the latest, oldest first. */
	readonly earlier: readonly CodingAgentEarlierSwarm[];
	/** The earlier swarm being reviewed; null for the latest. */
	readonly value: string | null;
	readonly onChange: (swarmId: string | null) => void;
}

/** Picks which of the session's swarms the tab shows; it is left out while the session ran only one. */
export function SwarmSwitcher({
	latestId,
	latestStartedAt,
	earlier,
	value,
	onChange,
}: SwarmSwitcherProps): JSX.Element | null {
	const { t, i18n } = useTranslation("swarm");
	if (earlier.length === 0) return null;
	const time = (at: number) =>
		new Date(at).toLocaleString(i18n.language, { month: "numeric", day: "numeric", hour: "numeric", minute: "2-digit" });
	return (
		<div className="flex shrink-0 px-[18px] pt-3">
			<select
				aria-label={t("switcher.label")}
				value={value ?? latestId}
				onChange={(event) => onChange(event.target.value === latestId ? null : event.target.value)}
				className="max-w-full cursor-pointer truncate bg-transparent py-0.5 text-[12px] text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
			>
				<option value={latestId}>{t("switcher.latest", { time: time(latestStartedAt) })}</option>
				{[...earlier].reverse().map((swarm, index) => (
					<option key={swarm.swarmId} value={swarm.swarmId}>
						{t("switcher.earlier", { index: earlier.length - index, time: time(swarm.startedAt) })}
					</option>
				))}
			</select>
		</div>
	);
}
