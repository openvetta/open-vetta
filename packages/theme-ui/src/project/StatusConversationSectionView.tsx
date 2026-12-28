import type { JSX, ReactNode } from "react";
import { SidebarSectionActionButton } from "../sidebar/SidebarSectionActionButton";

export interface StatusConversationSectionViewProps {
	/** 各状态分段；分段标题行带 `data-status-section-header`。 */
	list: ReactNode;
	moreLabel: string;
	onMoreClick: (event: React.MouseEvent<HTMLButtonElement>) => void;
}

/**
 * 按状态分组的会话区：没有自己的标题，「更多」借用第一段标题行的右侧，
 * 只在悬停标题行、按钮自身或键盘聚焦时出现，悬停会话行不打扰。
 */
export function StatusConversationSectionView({
	list,
	moreLabel,
	onMoreClick,
}: StatusConversationSectionViewProps): JSX.Element {
	return (
		<div className="group/status-area relative">
			<div className="absolute right-1 top-1 z-20 flex items-center opacity-0 transition-opacity focus-within:opacity-100 hover:opacity-100 group-has-[[data-status-section-header]:hover]/status-area:opacity-100">
				<SidebarSectionActionButton
					iconClassName="icon-[solar--menu-dots-bold]"
					label={moreLabel}
					onClick={onMoreClick}
					reveal="always"
				/>
			</div>
			{list}
		</div>
	);
}
