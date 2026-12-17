import type { IpcRenderer } from "electron";
import type { DesktopApi } from "../api.js";

const CHANGED_EVENT = "vetta:agent-profiles:changed";

export function createAgentProfilesApi(ipc: IpcRenderer): Pick<DesktopApi, "agentProfiles"> {
	return {
		agentProfiles: {
			list: () => ipc.invoke("vetta:agent-profiles:list"),
			listBlueprints: () => ipc.invoke("vetta:agent-profiles:blueprints"),
			create: (input) => ipc.invoke("vetta:agent-profiles:create", input),
			update: (id, input) => ipc.invoke("vetta:agent-profiles:update", id, input),
			delete: (id, input) => ipc.invoke("vetta:agent-profiles:delete", id, input),
			uploadAvatar: () => ipc.invoke("vetta:agent-profiles:upload-avatar"),
			onChanged: (listener) => {
				const handler = (): void => listener();
				ipc.on(CHANGED_EVENT, handler);
				return () => {
					ipc.removeListener(CHANGED_EVENT, handler);
				};
			},
		},
	};
}
