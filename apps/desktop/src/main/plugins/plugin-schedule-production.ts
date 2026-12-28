import { join } from "node:path";
import { getVettaHomePath } from "@vetta/action-rpc";
import { PLUGIN_HOST_EVENTS } from "../../shared/plugin-host-ipc.js";
import { broadcastPluginHostEvent } from "./plugin-host-events.js";
import { PluginScheduleService } from "./plugin-schedule-service.js";
import { PluginScheduleStore } from "./plugin-schedule-store.js";

let service: PluginScheduleService | undefined;

export function getPluginScheduleService(): PluginScheduleService {
	service ??= new PluginScheduleService(
		new PluginScheduleStore(join(getVettaHomePath(), "plugin-schedules.v1.json")),
		(pluginId, status) => broadcastPluginHostEvent(PLUGIN_HOST_EVENTS.SCHEDULE_CHANGED, { pluginId, status }),
	);
	return service;
}
