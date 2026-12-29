import type { JSX, ReactNode } from "react";
import { ScrollFade } from "../shared/ScrollFade";
import { QuickScrollOverlay, type QuickScrollLabels } from "./QuickScrollOverlay";

export interface ProjectsPanelSection {
	key: string;
	content: ReactNode;
	/** 新手引导定位用的锚点。 */
	tourAnchor?: string;
}

/** 渐隐高度：盖过浮在两端的「回到顶部」「去底部」按钮，按钮后面的文字才会淡下去。 */
const EDGE_FADE_SIZE = 40;

export interface ProjectsPanelViewProps {
	/** 底部被浮层（如玻璃按钮）盖住的高度（px）：列表铺到底，末尾留出这段空白，滚到底时最后一行不被挡。默认 0。 */
	bottomInset?: number;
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
	bottomInset = 0,
	emptyState,
	menus,
	onScrollRef,
	scrollElement,
	quickScrollLabels,
	sections,
	showEmpty,
}: ProjectsPanelViewProps): JSX.Element {
	const insetStyle = bottomInset > 0 ? { paddingBottom: bottomInset } : undefined;
	return (
		<div className="flex min-h-0 flex-1 flex-col overflow-hidden px-1.5 py-0.5">
			{showEmpty ? (
				<div className="min-h-0 flex-1 overflow-x-hidden overflow-y-auto no-scrollbar" style={insetStyle}>
					{emptyState}
				</div>
			) : (
				<QuickScrollOverlay
					bottomInset={bottomInset}
					labels={quickScrollLabels}
					scrollElement={scrollElement}
					className="min-h-0 flex-1"
				>
					<ScrollFade
						data-sidebar-selection-scroll="true"
						onScrollRef={onScrollRef}
						edges="both"
						fadeSize={EDGE_FADE_SIZE}
						bottomInset={bottomInset}
						style={insetStyle}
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
