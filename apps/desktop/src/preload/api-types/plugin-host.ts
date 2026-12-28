import type { PluginFsGrant, PluginFsPickDirectoryOptions, PluginFsPickFileOptions } from "@vetta-org/plugin-sdk";
import type { PluginFileGrantsChangedEvent } from "../../shared/plugin-host-ipc.js";

/** 插件宿主服务。`sessionId` 是插件的 capability session；`manage` 只给宿主自己的界面用。 */
export interface DesktopPluginHostApi {
	pickDirectory(sessionId: string, options?: PluginFsPickDirectoryOptions): Promise<PluginFsGrant | null>;
	pickFile(sessionId: string, options?: PluginFsPickFileOptions): Promise<PluginFsGrant | null>;
	listFileGrants(sessionId: string): Promise<PluginFsGrant[]>;
	releaseFileGrant(sessionId: string, grantId: string): Promise<void>;
	onFileGrantsChanged(handler: (event: PluginFileGrantsChangedEvent) => void): () => void;
	manage: {
		listFileGrants(pluginId: string): Promise<PluginFsGrant[]>;
		revokeFileGrant(pluginId: string, grantId: string): Promise<void>;
	};
}
