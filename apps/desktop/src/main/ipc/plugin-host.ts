import { ipcMain } from "electron";
import { PLUGIN_HOST_CHANNELS } from "../../shared/plugin-host-ipc.js";
import { getDesktopCapabilityHost } from "../capabilities/capability-host.js";
import {
	getPluginFileGrants,
	type PluginFilePickRequest,
	pickPluginFileGrant,
} from "../plugins/plugin-file-grants-production.js";
import { asPluginId, asRequiredString } from "./plugin-input-parsers.js";

function asFilePickRequest(value: unknown): PluginFilePickRequest {
	const raw = (value ?? {}) as Record<string, unknown>;
	const base = {
		access: raw.access === "write" ? ("write" as const) : ("read" as const),
		...(typeof raw.defaultPath === "string" ? { defaultPath: raw.defaultPath } : {}),
	};
	if (raw.kind !== "file") return { kind: "directory", ...base };
	const filters = (Array.isArray(raw.filters) ? raw.filters : []).flatMap((entry) => {
		const { name, extensions } = (entry ?? {}) as { name?: unknown; extensions?: unknown };
		if (typeof name !== "string" || !Array.isArray(extensions)) return [];
		return [{ name, extensions: extensions.filter((item): item is string => typeof item === "string") }];
	});
	return { kind: "file", ...base, ...(filters.length > 0 ? { filters } : {}) };
}

export function registerPluginHostIpc(): () => void {
	const adapter = getDesktopCapabilityHost().adapters.plugin;
	/** 插件身份只认 capability session，不接受调用方自报的 id。 */
	const pluginIdFor = (sessionId: unknown, permission: string): string =>
		adapter.pluginIdForSession(asPluginId(sessionId), { permission });

	ipcMain.handle(PLUGIN_HOST_CHANNELS.FILE_GRANT_PICK, (_event, sessionId: unknown, input: unknown) => {
		const request = asFilePickRequest(input);
		const pluginId = pluginIdFor(sessionId, "fs.read");
		if (request.access === "write") pluginIdFor(sessionId, "fs.write");
		return pickPluginFileGrant(pluginId, request);
	});
	ipcMain.handle(PLUGIN_HOST_CHANNELS.FILE_GRANT_LIST, (_event, sessionId: unknown) =>
		getPluginFileGrants().list(pluginIdFor(sessionId, "fs.read")),
	);
	ipcMain.handle(PLUGIN_HOST_CHANNELS.FILE_GRANT_RELEASE, (_event, sessionId: unknown, grantId: unknown) =>
		getPluginFileGrants().remove(pluginIdFor(sessionId, "fs.read"), asRequiredString(grantId, "grant id")),
	);
	ipcMain.handle(PLUGIN_HOST_CHANNELS.MANAGE_FILE_GRANT_LIST, (_event, pluginId: unknown) =>
		getPluginFileGrants().list(asPluginId(pluginId)),
	);
	ipcMain.handle(PLUGIN_HOST_CHANNELS.MANAGE_FILE_GRANT_REVOKE, (_event, pluginId: unknown, grantId: unknown) =>
		getPluginFileGrants().remove(asPluginId(pluginId), asRequiredString(grantId, "grant id")),
	);

	return () => {
		for (const channel of Object.values(PLUGIN_HOST_CHANNELS)) ipcMain.removeHandler(channel);
	};
}
