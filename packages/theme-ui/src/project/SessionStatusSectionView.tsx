import { cn } from "@vetta-org/ui/utils";
import { type JSX, type ReactNode, useId } from "react";
import { SIDEBAR_SECTION_TRIGGER_CLASS } from "../sidebar/SidebarSectionTriggerLabel";
import { SidebarProjectDisclosureContent, SidebarProjectDisclosureTrigger } from "./SidebarProjectDisclosure";

export interface SessionStatusSectionViewProps {
	children: ReactNode;
	count: number;
	/** 缺省表示这一段始终展开：标题只是文字，没有箭头也不能点。 */
	disclosure?: { open: boolean; onOpenChange: (open: boolean) => void };
	label: string;
}

/** 按状态分组时的一段会话，标题与「项目」「已归档」同款。 */
export function SessionStatusSectionView({
	children,
	count,
	disclosure,
	label,
}: SessionStatusSectionViewProps): JSX.Element {
	const contentId = useId();
	return (
		<div className="mt-2 pt-1 first:mt-0">
			<div className="group relative z-10 flex items-center gap-1 pb-1 pr-1">
				{disclosure ? (
					<SidebarProjectDisclosureTrigger
						contentId={contentId}
						label={label}
						open={disclosure.open}
						onOpenChange={disclosure.onOpenChange}
					/>
				) : (
					<div role="heading" aria-level={3} className={cn(SIDEBAR_SECTION_TRIGGER_CLASS, "cursor-default")}>
						<span className="truncate">{label}</span>
					</div>
				)}
				<span className="ml-auto pr-1.5 text-[11px] tabular-nums text-muted-foreground">{count}</span>
			</div>
			{disclosure ? (
				<SidebarProjectDisclosureContent id={contentId} open={disclosure.open}>
					{children}
				</SidebarProjectDisclosureContent>
			) : (
				children
			)}
		</div>
	);
}
