import { useAtomValue } from "jotai";
import { useMemo } from "react";
import { useTranslation } from "react-i18next";
import { pluginDecorAtom, resolvedThemeAtom } from "../store/atoms";
import { ORNAMENT_CATALOG, type OrnamentId } from "../theme/ornament";
import type { PluginDecorId } from "../theme/plugin-decor";
import { useHeroOrnament } from "./useHeroOrnament";

export interface OrnamentOption {
	active: boolean;
	hint: string;
	id: OrnamentId | PluginDecorId;
	label: string;
	/** 静态预览图；「无」没有预览，卡片改画空插槽。 */
	preview?: string;
}

/** 可选的装饰件：内置目录加已启用插件随包的，带本地化名称、预览图和选中态。 */
export function useOrnamentOptions(): OrnamentOption[] {
	const { ornament } = useHeroOrnament();
	const decor = useAtomValue(pluginDecorAtom);
	const mode = useAtomValue(resolvedThemeAtom);
	const { t } = useTranslation("settings");

	return useMemo<OrnamentOption[]>(
		() => [
			...ORNAMENT_CATALOG.map((entry) => ({
				id: entry.id,
				active: ornament.id === entry.id,
				label: t(entry.labelKey),
				hint: t(entry.hintKey),
				preview: entry.preview,
			})),
			...(decor?.ornaments ?? []).map((item) => ({
				id: item.id,
				active: ornament.id === item.id,
				label: item.label,
				hint: item.pluginName,
				preview: item.image[mode],
			})),
		],
		[decor, mode, ornament.id, t],
	);
}
