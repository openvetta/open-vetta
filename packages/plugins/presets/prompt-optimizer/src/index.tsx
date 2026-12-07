import { definePlugin } from "@vetta-org/plugin-sdk";
import "./style.css";
import { OptimizeStage } from "./OptimizeStage";
import { setRuntime } from "./runtime";
import { SettingsView } from "./SettingsView";
import { useOptimizeAction } from "./useOptimizeAction";

const SETTINGS_VIEW_ID = "settings";

export default definePlugin({
	activate(ctx) {
		setRuntime({
			ai: ctx.ai,
			storage: ctx.storage,
			i18n: ctx.i18n,
			notify: (options) => ctx.ui.notify(options),
			openSettings: () => ctx.ui.openWorkspaceView(SETTINGS_VIEW_ID),
			recentMessages: (limit) => ctx.conversation.getMessages({ limit }),
		});

		// 模型选择器左边的按钮：草稿交给模型改写，改完写回输入框或在舞台上挑。
		ctx.ui.registerComposerAction({ id: "optimize", order: 10, useAction: useOptimizeAction });

		// 挑优化方向、挑候选的全屏舞台，由按钮驱动开合。
		ctx.ui.registerGlobalSlot({ id: "stage", component: OptimizeStage });

		// 配好之后很少再来：只出现在 设置 → 更多选项 里，不占侧边栏。
		ctx.ui.registerWorkspaceView({
			id: SETTINGS_VIEW_ID,
			label: "%settings.title%",
			icon: "icon-[solar--magic-wand-2-linear]",
			description: "%settings.tagline%",
			sidebar: false,
			component: SettingsView,
		});
	},
});
