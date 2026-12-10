import type { ModelsConfigData } from "@preload/api";
import { atom } from "jotai";

/**
 * 本地模型目录的共享状态。
 *
 * 单独成模块（只依赖 jotai）是为了让不需要 IPC/浏览器环境的模块也能引用它。
 * 写入方统一是 model-catalog。
 */

/** 本地 models.json 的共享快照，null 表示尚未加载。 */
export const localModelsConfigAtom = atom<ModelsConfigData | null>(null);
