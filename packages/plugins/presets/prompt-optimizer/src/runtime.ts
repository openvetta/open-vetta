import type {
	ConversationMessage,
	PluginAiApi,
	PluginI18nApi,
	PluginStorageApi,
	PluginUiApi,
} from "@vetta-org/plugin-sdk";

/** 激活时拿到的宿主能力。React 组件拿不到 `ctx`，从这里取。 */
export interface OptimizerRuntime {
	readonly ai: PluginAiApi;
	readonly storage: PluginStorageApi;
	readonly i18n: PluginI18nApi;
	readonly notify: PluginUiApi["notify"];
	/** 打开 设置 → 更多选项 里本插件的设置页。 */
	readonly openSettings: () => void;
	/** 当前会话最后 `limit` 条消息，旧的在前；没有会话时为空。 */
	readonly recentMessages: (limit: number) => readonly ConversationMessage[];
}

// Module Federation 可能把本模块求值多次（宿主与 remote 各一份），共享状态挂在 globalThis 上。
const KEY = "__vettaPromptOptimizerRuntime__";

export function setRuntime(value: OptimizerRuntime): void {
	(globalThis as Record<string, unknown>)[KEY] = value;
}

export function runtime(): OptimizerRuntime {
	const value = (globalThis as Record<string, unknown>)[KEY];
	if (!value) throw new Error("Prompt optimizer runtime not initialized");
	return value as OptimizerRuntime;
}
