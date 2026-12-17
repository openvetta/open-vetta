import type { Disposable } from "@vetta-org/plugin-sdk";

/**
 * 与桌面 `plugin-style-loader.ts` 同一做法：每份样式放进 `vetta-plugins.<id>` 层，
 * 层序在 styles.css 里声明为最低，宿主的 Tailwind 工具类始终盖得过插件自带的重置。
 */
export function loadPluginStyles(pluginId: string, styleUrls: readonly string[]): Disposable {
	const layer = `vetta-plugins.${CSS.escape(pluginId)}`;
	const styles = styleUrls.map((href) => {
		const style = document.createElement("style");
		style.dataset.vettaPluginId = pluginId;
		style.textContent = `@import ${JSON.stringify(href)} layer(${layer});`;
		document.head.append(style);
		return style;
	});
	return {
		dispose() {
			for (const style of styles) style.remove();
		},
	};
}
