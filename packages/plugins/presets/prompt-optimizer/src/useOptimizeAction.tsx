import { type PluginComposerActionContext, type PluginComposerActionState, useTranslation } from "@vetta-org/plugin-sdk";
import { startOptimize, useFlowState } from "./flow";

/** 输入框上的「优化提示词」按钮：草稿为空时不可点，生成中转圈，舞台开着时呈选中态。 */
export function useOptimizeAction({ hasDraft, draft }: PluginComposerActionContext): PluginComposerActionState {
	const { t } = useTranslation();
	const state = useFlowState();
	const staged = state.phase === "choosing" || (state.phase === "results" && state.staged);
	return {
		title: t("action.title"),
		icon: <span className="icon-[solar--magic-stick-3-linear]" />,
		disabled: !hasDraft && state.phase === "idle",
		disabledReason: t("action.empty"),
		busy: state.phase === "results" && !state.staged,
		active: staged,
		onClick: () => void startOptimize(draft),
	};
}
