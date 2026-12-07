import { type PluginComposerActionContext, type PluginComposerActionState, useTranslation } from "@vetta-org/plugin-sdk";
import { openSettings, startOptimize, useFlowState } from "./flow";

/**
 * 输入框上的「优化提示词」按钮：生成中转圈，舞台开着时呈选中态。草稿为空也能点，点了提示先输入内容。
 * 悬停提示卡里放「设置」入口，不必再去设置里翻。
 */
export function useOptimizeAction({ draft }: PluginComposerActionContext): PluginComposerActionState {
	const { t } = useTranslation();
	const state = useFlowState();
	const staged = state.phase === "choosing" || (state.phase === "results" && state.staged);
	return {
		title: t("action.title"),
		tooltipDescription: t("action.description"),
		icon: <span className="icon-[solar--magic-wand-2-linear]" />,
		busy: state.phase === "results" && !state.staged,
		active: staged,
		onClick: () => void startOptimize(draft),
		tooltipLinks: [
			{
				id: "settings",
				label: t("action.settings"),
				icon: <span className="icon-[solar--settings-linear]" />,
				onSelect: openSettings,
			},
		],
	};
}
