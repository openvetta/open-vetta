import { SkillTypeIcon } from "@vetta-org/theme-ui/skills/skill-icon";
import { PanelRow } from "./PanelRow";
import type { CommandPanelSwarmEntry } from "./types";

/** 斜杠面板顶层唯一的蜂巢行：有多个蜂巢技能时进入二级列表，只有一个时直接选中它。 */
export function SwarmEntryRow({
	entry,
	index,
	active,
	onHover,
}: {
	entry: CommandPanelSwarmEntry;
	index: number;
	active: boolean;
	onHover: (index: number) => void;
}): JSX.Element {
	return (
		<PanelRow
			index={index}
			active={active}
			disabled={entry.disabled}
			title={entry.description || entry.label}
			onHover={onHover}
			onSelect={entry.onSelect}
		>
			<span className="flex h-5 w-5 shrink-0 items-center justify-center overflow-hidden rounded border border-border/40 bg-accent/50 text-foreground">
				<SkillTypeIcon icon={entry.icon} className="h-3 w-3" />
			</span>
			<span className="shrink-0 truncate text-[12.5px] font-medium text-foreground">{entry.label}</span>
			<span className="min-w-0 flex-1 truncate text-right text-[11px] text-muted-foreground/50">
				{entry.description}
			</span>
			{entry.drillable ? (
				<span className="icon-[solar--alt-arrow-right-linear] h-3.5 w-3.5 shrink-0 text-muted-foreground/50" />
			) : null}
		</PanelRow>
	);
}
