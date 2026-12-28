import { getPluginFileGrants } from "./plugin-file-grants-production.js";

/** 卸载插件时清掉宿主替它保存的授权：重新安装的同名插件不应继承它们。 */
export function clearPluginHostData(pluginId: string): void {
	getPluginFileGrants().clear(pluginId);
}
