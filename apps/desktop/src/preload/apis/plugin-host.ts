import type { IpcRenderer } from "electron";
import { PLUGIN_HOST_CHANNELS, PLUGIN_HOST_EVENTS } from "../../shared/plugin-host-ipc.js";
import type { DesktopApi } from "../api.js";
import { onIpcEvent } from "./helper.js";

export function createPluginHostApi(ipc: IpcRenderer): Pick<DesktopApi, "pluginHost"> {
	return {
		pluginHost: {
			pickDirectory: (sessionId, options) =>
				ipc.invoke(PLUGIN_HOST_CHANNELS.FILE_GRANT_PICK, sessionId, { ...options, kind: "directory" }),
			pickFile: (sessionId, options) =>
				ipc.invoke(PLUGIN_HOST_CHANNELS.FILE_GRANT_PICK, sessionId, { ...options, kind: "file" }),
			listFileGrants: (sessionId) => ipc.invoke(PLUGIN_HOST_CHANNELS.FILE_GRANT_LIST, sessionId),
			releaseFileGrant: (sessionId, grantId) =>
				ipc.invoke(PLUGIN_HOST_CHANNELS.FILE_GRANT_RELEASE, sessionId, grantId),
			onFileGrantsChanged: (handler) => onIpcEvent(ipc, PLUGIN_HOST_EVENTS.FILE_GRANTS_CHANGED, handler),
			onStorageChanged: (handler) => onIpcEvent(ipc, PLUGIN_HOST_EVENTS.STORAGE_CHANGED, handler),
			manage: {
				listFileGrants: (pluginId) => ipc.invoke(PLUGIN_HOST_CHANNELS.MANAGE_FILE_GRANT_LIST, pluginId),
				revokeFileGrant: (pluginId, grantId) =>
					ipc.invoke(PLUGIN_HOST_CHANNELS.MANAGE_FILE_GRANT_REVOKE, pluginId, grantId),
			},
		},
	};
}
