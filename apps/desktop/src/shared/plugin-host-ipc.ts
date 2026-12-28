/**
 * 插件宿主服务（按插件授权的目录等）的 IPC 通道。
 *
 * 带 `sessionId` 的通道由插件经 capability session 调用，插件身份与权限在主进程核对；
 * `MANAGE_*` 由宿主自己的界面调用，按插件 id 查看和撤销。
 */
export const PLUGIN_HOST_CHANNELS = {
	FILE_GRANT_PICK: "vetta:plugin-host:file-grant:pick",
	FILE_GRANT_LIST: "vetta:plugin-host:file-grant:list",
	FILE_GRANT_RELEASE: "vetta:plugin-host:file-grant:release",
	MANAGE_FILE_GRANT_LIST: "vetta:plugin-host:manage:file-grant:list",
	MANAGE_FILE_GRANT_REVOKE: "vetta:plugin-host:manage:file-grant:revoke",
} as const;

export const PLUGIN_HOST_EVENTS = {
	FILE_GRANTS_CHANGED: "vetta:plugin-host:file-grants-changed",
	STORAGE_CHANGED: "vetta:plugin-host:storage-changed",
} as const;

export interface PluginFileGrantsChangedEvent {
	readonly pluginId: string;
}

export interface PluginStorageChangedEvent {
	readonly pluginId: string;
	readonly revision: string;
	readonly changedPaths: readonly string[];
}
