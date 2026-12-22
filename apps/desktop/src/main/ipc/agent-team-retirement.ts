import { join } from "node:path";
import { getVettaHomePath } from "@vetta/action-rpc";
import { ipcMain } from "electron";
import type { AgentProfileRetirementNotice } from "../../shared/agent-profile-retirement.js";
import type { AgentTeamRetirementNotice } from "../../shared/agent-team-retirement.js";
import { takeAgentProfileRetirementNotice } from "../agent-team-retirement/agent-profile-retirement-report.js";
import { takeAgentTeamRetirementNotice } from "../agent-team-retirement/agent-team-retirement-report.js";
import { whenLegacyAgentDataRetired } from "../agent-team-retirement/agent-team-retirement-startup.js";

const CHANNELS = {
	TAKE_NOTICE: "vetta:agent-team-retirement:take-notice",
	TAKE_PROFILE_NOTICE: "vetta:agent-team-retirement:take-profile-notice",
} as const;

export function registerAgentTeamRetirementIpc(): () => void {
	ipcMain.handle(CHANNELS.TAKE_NOTICE, async (): Promise<AgentTeamRetirementNotice | null> => {
		await whenLegacyAgentDataRetired();
		return takeAgentTeamRetirementNotice(join(getVettaHomePath(), "archive", "agent-team"));
	});
	ipcMain.handle(CHANNELS.TAKE_PROFILE_NOTICE, async (): Promise<AgentProfileRetirementNotice | null> => {
		await whenLegacyAgentDataRetired();
		return takeAgentProfileRetirementNotice(join(getVettaHomePath(), "archive", "agent-profiles"));
	});
	return () => {
		ipcMain.removeHandler(CHANNELS.TAKE_NOTICE);
		ipcMain.removeHandler(CHANNELS.TAKE_PROFILE_NOTICE);
	};
}
