import type { AgentProfileRetirementNotice } from "../../shared/agent-profile-retirement.js";
import type { AgentTeamRetirementNotice } from "../../shared/agent-team-retirement.js";

export interface DesktopAgentTeamRetirementApi {
	/** The notice about retired Agent Team data, handed out once; null when there is nothing to tell. */
	takeNotice: () => Promise<AgentTeamRetirementNotice | null>;
	/** The notice about retired agent profiles (ADR-0186), handed out once; null when nothing of the user's changed. */
	takeProfileNotice: () => Promise<AgentProfileRetirementNotice | null>;
}
