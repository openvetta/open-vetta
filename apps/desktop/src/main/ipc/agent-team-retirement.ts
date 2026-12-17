import { join } from "node:path";
import { getVettaHomePath } from "@vetta/action-rpc";
import { ipcMain } from "electron";
import type { AgentTeamRetirementNotice } from "../../shared/agent-team-retirement.js";
import { takeAgentTeamRetirementNotice } from "../agent-team-retirement/agent-team-retirement-report.js";

const CHANNELS = {
	TAKE_NOTICE: "vetta:agent-team-retirement:take-notice",
} as const;

export function registerAgentTeamRetirementIpc(): () => void {
	ipcMain.handle(
		CHANNELS.TAKE_NOTICE,
		(): Promise<AgentTeamRetirementNotice | null> =>
			takeAgentTeamRetirementNotice(join(getVettaHomePath(), "archive", "agent-team")),
	);
	return () => {
		ipcMain.removeHandler(CHANNELS.TAKE_NOTICE);
	};
}
