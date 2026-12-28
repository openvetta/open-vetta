import type { JSX, ReactNode } from "react";
import { ScrollFade } from "../shared/ScrollFade";
import { QuickScrollOverlay, type QuickScrollLabels } from "./QuickScrollOverlay";

export interface ProjectsPanelSection {
	key: string;
	content: ReactNode;
	/** 新手引导定位用的锚点。 */
	tourAnchor?: string;
}

export interface ProjectsPanelViewProps {
	/** Host-resolved empty state (i18n). */
	emptyState: ReactNode;
	menus: ReactNode;
	/** All sections share this single scroll container. */
	onScrollRef: (el: HTMLDivElement | null) => void;
	scrollElement: HTMLElement | null;
	quickScrollLabels: QuickScrollLabels;
	/** 从上到下依次显示的分段；内容为空的分段由宿主事先去掉。 */
	sections: readonly ProjectsPanelSection[];
	showEmpty: boolean;
}

export function ProjectsPanelView({
	emptyState,
	menus,
	onScrollRef,
	scrollElement,
	quickScrollLabels,
	sections,
	showEmpty,
}: ProjectsPanelViewProps): JSX.Element {
	return (
		<div className="flex min-h-0 flex-1 flex-col overflow-hidden px-1.5 py-0.5">
			{showEmpty ? (
				<div className="min-h-0 flex-1 overflow-x-hidden overflow-y-auto no-scrollbar">{emptyState}</div>
			) : (
				<QuickScrollOverlay
					labels={quickScrollLabels}
					scrollElement={scrollElement}
					className="min-h-0 flex-1"
				>
					<ScrollFade
						data-sidebar-selection-scroll="true"
						onScrollRef={onScrollRef}
						className="min-h-0 flex-1 overflow-x-hidden overflow-y-auto no-scrollbar"
					>
						{sections.map((section) => (
							<div key={section.key} data-tour={section.tourAnchor}>
								{section.content}
							</div>
						))}
					</ScrollFade>
				</QuickScrollOverlay>
			)}

			{menus}
		</div>
	);
}
