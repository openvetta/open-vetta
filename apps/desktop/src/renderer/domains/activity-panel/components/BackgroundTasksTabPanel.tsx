import { BackgroundTaskStageView } from "@vetta-org/theme-ui/activity/BackgroundTaskStageView";
import { BackgroundTasksSplitView } from "@vetta-org/theme-ui/activity/BackgroundTasksSplitView";
import { BackgroundTasksTabPanelView } from "@vetta-org/theme-ui/activity/BackgroundTasksTabPanelView";
import { useBackgroundTasksTabPanelModel } from "../hooks/useBackgroundTasksTabPanelModel";
import { useActivityTabActivation, useActivityTabLayout } from "../registry/activation-context";

/** 独立模式下列表与详情并排；窄栏与浮窗放不下两栏，点开任务才弹出详情。 */
export function BackgroundTasksTabPanel(): JSX.Element {
	const standalone = useActivityTabLayout() === "standalone";
	const activated = useActivityTabActivation();
	const model = useBackgroundTasksTabPanelModel({
		detail: standalone ? (activated ? "beside" : "beside-hidden") : "stage",
	});
	const list = {
		items: model.items,
		emptyLabel: model.emptyLabel,
		taskCountLabel: model.taskCountLabel,
		clearFinishedLabel: model.clearFinishedLabel,
		onClearFinished: model.onClearFinished,
		stopLabel: model.stopLabel,
		onStop: model.onStop,
		onSelectItem: model.onSelectItem,
	};

	if (standalone) {
		return (
			<BackgroundTasksSplitView
				{...list}
				selectedItem={model.selectedItem}
				outputText={model.selectedOutput}
				outputLoading={model.selectedOutputLoading}
				detailLabels={model.stageLabels}
			/>
		);
	}
	return (
		<>
			<BackgroundTasksTabPanelView {...list} />
			<BackgroundTaskStageView
				item={model.selectedItem}
				outputText={model.selectedOutput}
				outputLoading={model.selectedOutputLoading}
				labels={model.stageLabels}
				onClose={model.onCloseStage}
				onStop={model.onStop}
			/>
		</>
	);
}
