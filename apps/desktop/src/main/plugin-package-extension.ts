import { extname } from "node:path";

/** 插件包扩展名常量单独成模块，避免主进程入口为了识别 argv 提前加载完整插件安装器。 */
export const VETTA_PLUGIN_PACKAGE_EXTENSION = ".vettapkg";

export function isVettaPluginPackagePath(filePath: string): boolean {
	return extname(filePath).toLowerCase() === VETTA_PLUGIN_PACKAGE_EXTENSION;
}
