import { dialog, ipcMain, webContents } from "electron";
import {
	parseCreateAgentProfileInput,
	parseDeleteAgentProfileInput,
	parseUpdateAgentProfileInput,
} from "../../shared/agent-profiles.js";
import { storeAgentAvatarFile } from "../agent-profiles/agent-avatar-store.js";
import { type AgentProfileStore, agentProfileStore } from "../agent-profiles/agent-profile-store.js";
import { initPluginAgentPresetSync } from "../agent-profiles/plugin-agent-preset-sync.js";

const CHANNELS = {
	LIST: "vetta:agent-profiles:list",
	BLUEPRINTS: "vetta:agent-profiles:blueprints",
	CREATE: "vetta:agent-profiles:create",
	UPDATE: "vetta:agent-profiles:update",
	DELETE: "vetta:agent-profiles:delete",
	UPLOAD_AVATAR: "vetta:agent-profiles:upload-avatar",
} as const;

/** Main tells renderers the library changed without them asking: plugin installs, reloads and language switches. */
const CHANGED_EVENT = "vetta:agent-profiles:changed";

export interface AgentProfilesIpcDependencies {
	readonly profiles: Pick<
		AgentProfileStore,
		"list" | "listBlueprints" | "createAgent" | "updateAgent" | "deleteAgent" | "onChanged"
	>;
}

export function registerAgentProfilesIpc(
	dependencies: AgentProfilesIpcDependencies = { profiles: agentProfileStore },
): () => void {
	const { profiles } = dependencies;
	// 必须先于任何一次读档案：首次读取要按当前可用的插件 blueprint 决定铺哪些档案。
	initPluginAgentPresetSync();
	const unsubscribeChanged = profiles.onChanged(() => broadcast(CHANGED_EVENT));
	ipcMain.handle(CHANNELS.LIST, () => profiles.list());
	ipcMain.handle(CHANNELS.BLUEPRINTS, () => profiles.listBlueprints());
	ipcMain.handle(CHANNELS.CREATE, (_event, input: unknown) =>
		profiles.createAgent(parseCreateAgentProfileInput(input)),
	);
	ipcMain.handle(CHANNELS.UPDATE, (_event, agentProfileId: unknown, input: unknown) =>
		profiles.updateAgent(requiredString(agentProfileId, "agentProfileId"), parseUpdateAgentProfileInput(input)),
	);
	ipcMain.handle(CHANNELS.DELETE, (_event, agentProfileId: unknown, input: unknown) =>
		profiles.deleteAgent(requiredString(agentProfileId, "agentProfileId"), parseDeleteAgentProfileInput(input)),
	);
	ipcMain.handle(CHANNELS.UPLOAD_AVATAR, () => pickAgentAvatar());
	return () => {
		unsubscribeChanged();
		for (const channel of Object.values(CHANNELS)) ipcMain.removeHandler(channel);
	};
}

/** Lets the user pick a local image; main copies it into the avatar directory and returns a URL the renderer loads. */
export async function pickAgentAvatar(): Promise<string | undefined> {
	const result = await dialog.showOpenDialog({
		properties: ["openFile"],
		filters: [{ name: "Images", extensions: ["png", "jpg", "jpeg", "webp", "gif"] }],
	});
	const source = result.canceled ? undefined : result.filePaths[0];
	if (!source) return undefined;
	return (await storeAgentAvatarFile(source)).url;
}

function requiredString(value: unknown, field: string): string {
	if (typeof value !== "string" || value.trim().length === 0) throw new Error(`${field} must be a non-empty string`);
	return value;
}

function broadcast(channel: string): void {
	for (const contents of webContents.getAllWebContents()) {
		if (contents.isDestroyed()) continue;
		try {
			contents.send(channel);
		} catch {
			// ignore gone frames
		}
	}
}
