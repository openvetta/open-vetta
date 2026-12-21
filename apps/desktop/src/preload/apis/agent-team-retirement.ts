import type { IpcRenderer } from "electron";
import type { DesktopApi } from "../api.js";

const CHANNELS = {
	TAKE_NOTICE: "vetta:agent-team-retirement:take-notice",
	TAKE_PROFILE_NOTICE: "vetta:agent-team-retirement:take-profile-notice",
} as const;

export function createAgentTeamRetirementApi(ipc: IpcRenderer): Pick<DesktopApi, "agentTeamRetirement"> {
	return {
		agentTeamRetirement: {
			takeNotice: () => ipc.invoke(CHANNELS.TAKE_NOTICE),
			takeProfileNotice: () => ipc.invoke(CHANNELS.TAKE_PROFILE_NOTICE),
		},
	};
}
