import { getPluginFileGrants } from "./plugin-file-grants-production.js";
import { getPluginScheduleService } from "./plugin-schedule-production.js";

/** 卸载插件时清掉宿主替它保存的授权与定时任务记录：重新安装的同名插件不应继承它们。 */
export function clearPluginHostData(pluginId: string): void {
	getPluginFileGrants().clear(pluginId);
	getPluginScheduleService().clear(pluginId);
}
