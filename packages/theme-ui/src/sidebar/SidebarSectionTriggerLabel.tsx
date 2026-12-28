import { cn } from "@vetta-org/ui/utils";
import type { JSX } from "react";

export const SIDEBAR_SECTION_TRIGGER_CLASS =
	"group/section-trigger inline-flex min-w-0 cursor-pointer items-center gap-1 rounded-md py-1 pl-2.5 pr-2 text-start text-[13px] font-medium text-foreground/75 focus-visible:outline-1 focus-visible:outline-ring focus-visible:outline-offset-[-1px]";

/** 紧跟在分段标题文字右侧的数量，比标题文字更淡。 */
export function SidebarSectionCount({ count }: { count: number }): JSX.Element {
	return <span className="shrink-0 text-[11px] font-normal tabular-nums text-muted-foreground/80">{count}</span>;
}

export function SidebarSectionTriggerLabel({
	count,
	label,
	open,
}: { count?: number; label: string; open: boolean }): JSX.Element {
	return (
		<>
			<span className="truncate transition-colors group-hover/section-trigger:text-foreground">{label}</span>
			{count !== undefined ? <SidebarSectionCount count={count} /> : null}
			<span
				aria-hidden="true"
				className={cn(
					// 只在悬停标题行或键盘聚焦时出现，平时标题只留文字和数量。
					"size-3 shrink-0 opacity-0 transition-opacity group-hover:opacity-100 group-focus-visible/section-trigger:opacity-100",
					open ? "icon-[solar--alt-arrow-down-linear]" : "icon-[solar--alt-arrow-right-linear]",
				)}
			/>
		</>
	);
}
