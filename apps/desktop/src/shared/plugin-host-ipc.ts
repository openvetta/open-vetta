import type { PluginScheduleStatus } from "@vetta-org/plugin-sdk";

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
	SYSTEM_NOTIFICATION: "vetta:plugin-host:system-notification",
	SCHEDULE_REGISTER: "vetta:plugin-host:schedule:register",
	SCHEDULE_UNREGISTER: "vetta:plugin-host:schedule:unregister",
	SCHEDULE_RUN_NOW: "vetta:plugin-host:schedule:run-now",
	SCHEDULE_CANCEL: "vetta:plugin-host:schedule:cancel",
	SCHEDULE_STATUS: "vetta:plugin-host:schedule:status",
	SCHEDULE_PROGRESS: "vetta:plugin-host:schedule:progress",
	SCHEDULE_FINISH: "vetta:plugin-host:schedule:finish",
	MANAGE_SCHEDULE_LIST: "vetta:plugin-host:manage:schedule:list",
	MANAGE_SCHEDULE_SET_ENABLED: "vetta:plugin-host:manage:schedule:set-enabled",
	CONNECTION_STATUS: "vetta:plugin-host:connection:status",
	CONNECTION_SET_CLIENT: "vetta:plugin-host:connection:set-client",
	CONNECTION_AUTHORIZE: "vetta:plugin-host:connection:authorize",
	CONNECTION_ACCESS_TOKEN: "vetta:plugin-host:connection:access-token",
	CONNECTION_DISCONNECT: "vetta:plugin-host:connection:disconnect",
	MANAGE_CONNECTION_LIST: "vetta:plugin-host:manage:connection:list",
	MANAGE_CONNECTION_DISCONNECT: "vetta:plugin-host:manage:connection:disconnect",
	MANAGE_FILE_GRANT_LIST: "vetta:plugin-host:manage:file-grant:list",
	MANAGE_FILE_GRANT_REVOKE: "vetta:plugin-host:manage:file-grant:revoke",
} as const;

export const PLUGIN_HOST_EVENTS = {
	FILE_GRANTS_CHANGED: "vetta:plugin-host:file-grants-changed",
	SCHEDULE_RUN: "vetta:plugin-host:schedule-run",
	SCHEDULE_ABORT: "vetta:plugin-host:schedule-abort",
	SCHEDULE_CHANGED: "vetta:plugin-host:schedule-changed",
	CONNECTION_CHANGED: "vetta:plugin-host:connection-changed",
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

/** 主进程让注册任务的那个插件实例开始运行。 */
export interface PluginScheduleRunEvent {
	readonly sessionId: string;
	readonly taskId: string;
	readonly runId: string;
	readonly reason: "schedule" | "manual";
	readonly lastRunAt: number | null;
}

export interface PluginScheduleAbortEvent {
	readonly sessionId: string;
	readonly runId: string;
}

export interface PluginScheduleChangedEvent {
	readonly pluginId: string;
	readonly status: PluginScheduleStatus;
}

export interface PluginSystemNotificationRequest {
	readonly title: string;
	readonly message: string;
	readonly openView?: { readonly viewId: string; readonly params?: Readonly<Record<string, string>> };
}

/** 只说哪个连接变了；账号信息由有权限的一方自己来取。 */
export interface PluginConnectionChangedEvent {
	readonly pluginId: string;
	readonly providerId: string;
}
