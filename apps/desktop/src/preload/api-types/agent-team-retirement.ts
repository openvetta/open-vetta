import type { AgentTeamRetirementNotice } from "../../shared/agent-team-retirement.js";

export interface DesktopAgentTeamRetirementApi {
	/** The notice about retired Agent Team data, handed out once; null when there is nothing to tell. */
	takeNotice: () => Promise<AgentTeamRetirementNotice | null>;
}
