import type { ModelsConfigData } from "@preload/api";
import { getDefaultStore } from "jotai";
import { localModelsConfigAtom } from "./model-catalog-atoms";
import { createModelCatalogSync, type ModelCatalogSync } from "./model-catalog-sync";

export { localModelsConfigAtom } from "./model-catalog-atoms";

/**
 * 应用级本地模型目录同步器（models.json）。
 *
 * 采用 stale-while-revalidate——打开模型 popover、窗口重新获得焦点时按 TTL
 * 后台重拉，先展示旧值再无感替换；设置页保存或外部工具改盘后通过 force 立即刷新。
 */
export const modelCatalog: ModelCatalogSync = createModelCatalogSync<ModelsConfigData>({
	now: () => Date.now(),
	loadLocal: () => window.vetta.models.get(),
	applyLocal: (config) => getDefaultStore().set(localModelsConfigAtom, config),
	onError: (error) => {
		console.warn("[modelCatalog] local 目录刷新失败，继续沿用上次结果：", error);
	},
});
