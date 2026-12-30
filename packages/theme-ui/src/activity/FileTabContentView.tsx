import { cn } from "@vetta-org/ui/utils";
import { type JSX, type ReactNode } from "react";
import { ResizeHandle } from "../layout/ResizeHandle";

/**
 * 两种布局都由所在容器决定，用 CSS 判断：标签内容在分屏与独立模式之间只搬动 DOM，不重新渲染。
 *
 * - 分屏（默认）：预览与文件树同底色，中间一条分割线，顶部留边距。
 * - 独立模式（在 `data-activity-standalone-stage` 里）：预览是无边框圆角卡片，在容器底色
 *   （`--activity-surface`）上叠一层前景色与文件树区分，深浅主题都成立。
 *
 * 改写 `--background` 而不是只换外层底色，编辑器等内容才会跟着变，不露出两种底。
 */
const ROOT_LAYOUT = "pt-2 in-[[data-activity-standalone-stage]]:pt-0";
const DIVIDER = "border-r border-border/50 in-[[data-activity-standalone-stage]]:border-r-0";
const PREVIEW_SURFACE = cn(
	"bg-background [--background:var(--panel)]",
	"in-[[data-activity-standalone-stage]]:mr-2 in-[[data-activity-standalone-stage]]:mb-2 in-[[data-activity-standalone-stage]]:rounded-xl",
	"in-[[data-activity-standalone-stage]]:[--background:color-mix(in_srgb,var(--activity-surface)_95%,var(--foreground))]",
);

export interface FileTabContentViewProps {
	showTree: boolean;
	showPreview: boolean;
	treeWidth: number;
	onTreeResize: (delta: number) => void;
	/** Host file tree panel. */
	tree: ReactNode;
	/** Host preview panel (null when not showing). */
	preview: ReactNode;
}

/**
 * File tab split layout: tree + optional preview. Host injects FilesPanel / FilePreviewView.
 */
export function FileTabContentView({
	showTree,
	showPreview,
	treeWidth,
	onTreeResize,
	tree,
	preview,
}: FileTabContentViewProps): JSX.Element {
	return (
		<div className={cn("flex h-full min-h-0 w-full flex-1 overflow-hidden", ROOT_LAYOUT)}>
			{showTree && (
				<div
					className={
						showPreview
							? "flex h-full min-h-0 shrink-0 flex-col overflow-hidden"
							: "flex h-full min-h-0 flex-1 flex-col overflow-hidden"
					}
					style={showPreview ? { width: treeWidth } : undefined}
				>
					<div className="flex min-h-0 flex-1 flex-col overflow-hidden">{tree}</div>
				</div>
			)}
			{/* 手柄不占宽度，从分界处向预览一侧伸出：贴在树的右缘会盖住滚动条，指不到也拖不动；
			    单独留一条空隙又会让树的行左右边距不对称。把手贴的是预览的左边，所以位移取反。 */}
			{showTree && showPreview && (
				<div className={cn("relative shrink-0", DIVIDER)}>
					<ResizeHandle side="left" onResize={(delta) => onTreeResize(-delta)} />
				</div>
			)}
			{showPreview && preview && (
				<div
					className={cn(
						"flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden",
						PREVIEW_SURFACE,
						!showTree && "in-[[data-activity-standalone-stage]]:ml-2",
					)}
				>
					{preview}
				</div>
			)}
		</div>
	);
}
