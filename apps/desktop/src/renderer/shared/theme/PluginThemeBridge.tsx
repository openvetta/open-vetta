import type { InstalledPlugin } from "@preload/api";
import { resolvePluginText } from "@vetta-org/plugin-sdk";
import { useAtomValue, useSetAtom } from "jotai";
import { useEffect } from "react";
import { languageAtom, themeNameAtom } from "../store/atoms";
import { applyStoredTheme, THEME_STORAGE_KEY } from "./apply";
import { DEFAULT_THEME_ID, resolveThemeId } from "./themes";
import { type PluginTheme, pluginThemeId, setPluginThemes, syncPluginThemeCache } from "./themes/plugin-themes";

function collectPluginThemes(plugins: readonly InstalledPlugin[], locale: string): PluginTheme[] {
	return plugins
		.filter((plugin) => plugin.enabled)
		.flatMap((plugin) => {
			const text = (raw: string) => resolvePluginText(raw, plugin.locales, locale, plugin.defaultLocale);
			return (plugin.themes ?? []).map(({ id, label, light, dark }) => ({
				id: pluginThemeId(plugin.id, id),
				label: text(label),
				pluginName: text(plugin.name),
				light,
				dark,
			}));
		});
}

/**
 * 把已启用插件携带的主题并入主题表，并让当前配色跟上插件的启用、停用、更新与卸载。
 *
 * 主题是清单里的静态数据，所以直接从插件列表取，不经过插件激活：插件代码加载失败时
 * 它带的主题照样能用。
 */
export function PluginThemeBridge(): null {
	const locale = useAtomValue(languageAtom);
	const setThemeName = useSetAtom(themeNameAtom);

	useEffect(() => {
		let latestRequest = 0;
		let disposed = false;
		const refresh = async (): Promise<void> => {
			const request = ++latestRequest;
			let plugins: InstalledPlugin[];
			try {
				plugins = await window.vetta.plugins.list();
			} catch (error) {
				console.error("[plugin-themes] failed to list plugins", error);
				return;
			}
			if (disposed || request !== latestRequest) return;
			setPluginThemes(collectPluginThemes(plugins, locale));
			const selectedId = localStorage.getItem(THEME_STORAGE_KEY) ?? DEFAULT_THEME_ID;
			if (syncPluginThemeCache(selectedId)) applyStoredTheme();
			setThemeName(resolveThemeId(selectedId));
		};
		void refresh();
		const unsubscribe = window.vetta.plugins.onPluginsChanged((event) => {
			if (event?.reload !== false) void refresh();
		});
		return () => {
			disposed = true;
			unsubscribe();
		};
	}, [locale, setThemeName]);

	return null;
}
