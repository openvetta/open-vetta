import type { PluginHeaderActionState } from "./ui.js";

/** 输入栏动作可以出现的页面，与 {@link PluginHeaderActionSurface} 同义。 */
export type PluginComposerActionSurface = "conversation" | "new-session";

/**
 * 输入栏动作读写草稿的入口。草稿是用户还没发出去的话，所以读和写各有一道权限；
 * 未授予时读到空串、写入被忽略并在控制台警告。
 */
export interface PluginComposerDraftApi {
	/**
	 * 此刻输入框里的全文（引用的文件、技能等以文本形式出现）。需要 `conversation.draft.read`。
	 * 在点击回调里调用：宿主不把逐键变化推给插件。
	 */
	read(): string;
	/**
	 * 用 `text` 整体替换草稿，并把焦点还给输入框。需要 `conversation.draft.write`。
	 * 走编辑器的正常更新，用户按撤销能回到替换之前。
	 */
	replace(text: string): void;
}

/** 输入栏动作此刻能拿到的上下文。会继续生长，按需解构。 */
export interface PluginComposerActionContext {
	surface: PluginComposerActionSurface;
	/** 当前工作目录；没有项目时为 `null`。 */
	cwd: string | null;
	/**
	 * 输入框里有没有内容。只在空与非空之间切换时变化，不会让 hook 每敲一个字重跑一次；
	 * 需要全文时在点击回调里调 `draft.read()`。
	 */
	hasDraft: boolean;
	draft: PluginComposerDraftApi;
}

/**
 * 输入栏动作此刻的声明，由 {@link PluginComposerActionContribution.useAction} 返回。
 *
 * 字段含义与 {@link PluginHeaderActionState} 相同（`click` / `menuItems` / `popover` 三选一，
 * 宿主校验与截断规则也一样），只是没有文字：输入栏只放图标，名称靠 `title`。
 */
export interface PluginComposerActionState
	extends Pick<
		PluginHeaderActionState,
		"title" | "icon" | "badge" | "tone" | "active" | "disabled" | "disabledReason" | "onClick" | "menuItems" | "popover"
	> {
	/**
	 * 正在处理（例如等模型返回）。宿主把图标换成转圈并拦下点击，处理完记得改回 `false`。
	 */
	busy?: boolean;
}

/**
 * 输入栏模型选择器左侧的一格（`ui.slot.composer-action`）。
 *
 * 所有插件的输入栏动作排成一行，按 `order` 从左到右；输入栏放不下时，从右往左收进这一行最右边的
 * 「收纳」按钮，点开是一个列表。所以插件**不能**假定自己一定露在输入栏上。
 * 外观由宿主统一（与附件、语音按钮同一种图标按钮），插件只能声明图标与行为。
 */
export interface PluginComposerActionContribution {
	/** 贡献 id，在本插件内唯一，最长 64 字符。 */
	id: string;
	/** 排序权重，小的靠左；省略排在最后。同值按插件 id、注册顺序稳定排序。 */
	order?: number;
	/** 出现在哪些页面，默认两处都出现。 */
	surfaces?: readonly PluginComposerActionSurface[];
	/**
	 * 返回动作此刻的声明，返回 `null` 表示当前不适用，宿主不显示也不占位。
	 * 与 {@link PluginHeaderActionContribution.useAction} 一样是 **React hook**，约束也相同：
	 * 渲染期保持纯计算，抛错只让这一项消失。
	 */
	useAction: (context: PluginComposerActionContext) => PluginComposerActionState | null;
}
