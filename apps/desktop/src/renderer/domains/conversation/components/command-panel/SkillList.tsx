import type { SkillInfo } from "@preload/api";
import { SkillTypeIcon } from "@vetta-org/theme-ui/skills/skill-icon";
import { PanelRow } from "./PanelRow";
import { SkillListEmpty } from "./SkillListEmpty";
import type { SkillListProps } from "./types";

/** 单行 32px：20px 图标 + 名称 + source 小标签 + 同行右侧灰色描述。 */
function SkillListItem({
	skill,
	index,
	active,
	icon,
	sourceLabel,
	disabled,
	onHover,
	onSelect,
}: {
	skill: SkillInfo;
	index: number;
	active: boolean;
	icon?: string;
	sourceLabel?: string;
	disabled?: boolean;
	onHover: () => void;
	onSelect: () => void;
}): JSX.Element {
	return (
		<PanelRow
			index={index}
			active={active}
			disabled={disabled}
			title={skill.description || skill.name}
			onHover={onHover}
			onSelect={onSelect}
		>
			{/* 与能力广场同一套图标：市场目录的图 → Solar 预设 → 默认图 */}
			<span className="flex h-5 w-5 shrink-0 items-center justify-center overflow-hidden rounded border border-border/40 bg-accent/50 text-foreground">
				<SkillTypeIcon icon={icon} className="h-3 w-3" />
			</span>
			<span className="shrink-0 truncate text-[12.5px] font-medium text-foreground">
				{skill.alias || skill.name}
			</span>
			{sourceLabel && (
				<span className="shrink-0 rounded-full bg-primary/10 px-1.5 text-[9px] font-medium text-muted-foreground/60">
					{sourceLabel}
				</span>
			)}
			{skill.description && (
				<span className="min-w-0 flex-1 truncate text-right text-[11px] text-muted-foreground/50">
					{skill.description}
				</span>
			)}
		</PanelRow>
	);
}

/**
 * skill 与场景合并后的单列列表。
 * 排序在 useSkillList 里完成（调用次数 → 类别 → 最近使用 → 名称），这里只负责渲染。
 */
export function SkillList({
	items,
	activeIndex,
	indexOffset = 0,
	labels,
	filtering,
	limit,
	resolveIcon,
	onHover,
	onSelect,
	title,
	disabled,
	note,
	hint,
}: SkillListProps): JSX.Element {
	const heading = title ? (
		<div className="flex items-baseline gap-2 px-4 pb-1 pt-1">
			<span className="shrink-0 text-[10px] font-medium uppercase tracking-wider text-muted-foreground/50">
				{title}
			</span>
			{note ? <span className="min-w-0 truncate text-[10.5px] text-muted-foreground/60">{note}</span> : null}
			{hint ? <span className="ml-auto shrink-0 text-[10px] text-muted-foreground/50">{hint}</span> : null}
		</div>
	) : null;
	if (items.length === 0) {
		return (
			<>
				{heading}
				<SkillListEmpty filtering={filtering} labels={labels} />
			</>
		);
	}
	const visible = limit === undefined ? items : items.slice(0, limit);
	return (
		<div className="py-1">
			{heading}
			{visible.map((skill, index) => (
				<SkillListItem
					key={`${skill.type}-${skill.source}-${skill.name}`}
					skill={skill}
					index={index + indexOffset}
					active={index === activeIndex}
					icon={resolveIcon?.(skill)}
					sourceLabel={skill.sourcePluginName ?? labels.sourceLabel?.(skill.source)}
					disabled={disabled}
					onHover={() => onHover(index)}
					onSelect={() => onSelect(skill)}
				/>
			))}
		</div>
	);
}
