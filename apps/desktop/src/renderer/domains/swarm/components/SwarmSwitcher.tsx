import {
	DropdownMenu,
	DropdownMenuContent,
	DropdownMenuRadioGroup,
	DropdownMenuRadioItem,
	DropdownMenuTrigger,
} from "@vetta-org/ui";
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
	const options = [
		{ id: latestId, label: t("switcher.latest", { time: time(latestStartedAt) }) },
		...[...earlier].reverse().map((swarm, index) => ({
			id: swarm.swarmId,
			label: t("switcher.earlier", { index: earlier.length - index, time: time(swarm.startedAt) }),
		})),
	];
	const selected = value ?? latestId;
	const label = t("switcher.label");
	return (
		<div className="flex shrink-0 px-[18px] pt-3">
			<DropdownMenu>
				<DropdownMenuTrigger asChild>
					<button
						type="button"
						aria-label={label}
						title={label}
						className="flex max-w-full items-center gap-1 py-0.5 text-[12px] text-muted-foreground outline-none transition-colors hover:text-foreground focus-visible:text-foreground"
					>
						<span className="truncate">{options.find((option) => option.id === selected)?.label}</span>
						<span className="icon-[solar--alt-arrow-down-linear] h-3 w-3 shrink-0 opacity-60" aria-hidden />
					</button>
				</DropdownMenuTrigger>
				<DropdownMenuContent align="start">
					<DropdownMenuRadioGroup
						value={selected}
						onValueChange={(swarmId) => onChange(swarmId === latestId ? null : swarmId)}
					>
						{options.map((option) => (
							<DropdownMenuRadioItem key={option.id} value={option.id}>
								{option.label}
							</DropdownMenuRadioItem>
						))}
					</DropdownMenuRadioGroup>
				</DropdownMenuContent>
			</DropdownMenu>
		</div>
	);
}
