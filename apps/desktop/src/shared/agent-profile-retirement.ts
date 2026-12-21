/** What the one-time notice after agent profiles were retired tells the user (ADR-0186). */
export interface AgentProfileRetirementNotice {
	/** Profiles the user created that became skills. */
	readonly convertedProfiles: number;
	/** Scheduled tasks whose prompt now starts with the converted skill. */
	readonly rewrittenTasks: number;
	/** Where the profile library was moved. */
	readonly archivePath: string;
}
