import { cn } from "@vetta-org/ui/utils";
import { type JSX, type ReactNode, useId } from "react";
import { SidebarSectionActionButton } from "../sidebar/SidebarSectionActionButton";
import { SidebarProjectDisclosureContent, SidebarProjectDisclosureTrigger } from "./SidebarProjectDisclosure";

export interface DefaultConversationSectionViewLabels {
	more: string;
	newSession: string;
	title: string;
}

export interface DefaultConversationSectionViewProps {
	className?: string;
	/** 折叠时显示在标题右侧的会话数；读取中为空。 */
	count?: number;
	labels: DefaultConversationSectionViewLabels;
	list: ReactNode;
	onMoreClick: (event: React.MouseEvent<HTMLButtonElement>) => void;
	onNewSession: () => void;
	onOpenChange: (open: boolean) => void;
	onOpenContextMenu: (event: React.MouseEvent) => void;
	open: boolean;
	/** 对话列表为空时常驻标题行操作，引导开始第一个对话；有对话后只在悬停标题行时出现。 */
	actionsAlwaysVisible?: boolean;
}

/**
 * 该区块不再自带滚动容器：项目区与对话区共用侧栏面板的同一个滚动区。
 */
export function DefaultConversationSectionView({
	className,
	count,
	labels,
	list,
	onMoreClick,
	onNewSession,
	onOpenChange,
	onOpenContextMenu,
	open,
	actionsAlwaysVisible = false,
}: DefaultConversationSectionViewProps): JSX.Element {
	const contentId = useId();
	const reveal = actionsAlwaysVisible ? "always" : "hover";
	return (
		<div className={cn("-mx-1.5 flex flex-col", className)}>
			<div
				className="group flex shrink-0 items-center justify-between pb-0.5 pl-1.5 pr-2.5 pt-1"
				onContextMenu={onOpenContextMenu}
			>
				<SidebarProjectDisclosureTrigger
					contentId={contentId}
					count={open ? undefined : count}
					label={labels.title}
					open={open}
					onOpenChange={onOpenChange}
				/>
				<div className="flex shrink-0 items-center">
					<SidebarSectionActionButton
						iconClassName="icon-[solar--menu-dots-bold]"
						label={labels.more}
						onClick={onMoreClick}
						reveal={reveal}
					/>
					<SidebarSectionActionButton
						iconClassName="icon-[solar--add-linear]"
						label={labels.newSession}
						onClick={onNewSession}
						reveal={reveal}
					/>
				</div>
			</div>
			<SidebarProjectDisclosureContent id={contentId} open={open}>
				{list}
			</SidebarProjectDisclosureContent>
		</div>
	);
}
