/** What the one-time notice after the Agent Team retirement tells the user (ADR-0184). */
export interface AgentTeamRetirementNotice {
	/** User Teams that became skills. */
	readonly convertedTeams: number;
	/** Team conversations that became ordinary conversations. */
	readonly convertedConversations: number;
	/** Where the original Team data and member execution records were moved. */
	readonly archivePath: string;
}
