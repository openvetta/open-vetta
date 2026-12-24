import { ButtonGroup, ButtonGroupItem } from "@vetta-org/ui/button-group";
import type { JSX } from "react";
import { useClaimPageHeaderTrailing } from "../app-shell/page-header-trailing";

export interface ProjectDetailHeaderActionsLabels {
	closeActivityPanel: string;
	exportTitle: string;
	newSession: string;
	openActivityPanel: string;
	showInFolderTitle: string;
}

export interface ProjectDetailHeaderActionsProps {
	activityOpen: boolean;
	exportable: boolean;
	labels: ProjectDetailHeaderActionsLabels;
	onExport: () => void;
	onNewSession: () => void;
	onShowInFolder: () => void;
	onToggleActivity: () => void;
}

/**
 * 项目详情页的顶栏右侧按钮组，由宿主放进页头右侧插槽，因此始终在活动面板上方、不随面板开合移动。
 * 分组与会话页一致：左边是页面动作，活动面板开关（及 Windows / Linux 的窗口控制器）单独一组固定在最右。
 */
export function ProjectDetailHeaderActions({
	activityOpen,
	exportable,
	labels,
	onExport,
	onNewSession,
	onShowInFolder,
	onToggleActivity,
}: ProjectDetailHeaderActionsProps): JSX.Element {
	const windowControls = useClaimPageHeaderTrailing();
	const panelTitle = activityOpen ? labels.closeActivityPanel : labels.openActivityPanel;
	return (
		<div className="flex shrink-0 items-center gap-2">
			<ButtonGroup blur={false} data-chrome-group>
				<ButtonGroupItem
					title={labels.newSession}
					aria-label={labels.newSession}
					onClick={onNewSession}
					icon={<span className="icon-[solar--pen-new-square-linear] text-[14px]" />}
				/>
				<ButtonGroupItem
					title={labels.showInFolderTitle}
					aria-label={labels.showInFolderTitle}
					onClick={onShowInFolder}
					icon={<span className="icon-[solar--folder-open-linear] text-[14px]" />}
				/>
				{exportable && (
					<ButtonGroupItem
						title={labels.exportTitle}
						aria-label={labels.exportTitle}
						onClick={onExport}
						icon={<span className="icon-[solar--export-linear] text-[14px]" />}
					/>
				)}
			</ButtonGroup>
			<ButtonGroup
				blur={false}
				data-chrome-group
				data-header-action-pinned
				data-header-action-divided
				className="relative"
			>
				<ButtonGroupItem
					active={activityOpen}
					title={panelTitle}
					aria-label={panelTitle}
					onClick={onToggleActivity}
					icon={<span className="icon-[solar--sidebar-minimalistic-linear] -scale-x-100 text-[14px]" />}
				/>
				{windowControls}
			</ButtonGroup>
		</div>
	);
}
