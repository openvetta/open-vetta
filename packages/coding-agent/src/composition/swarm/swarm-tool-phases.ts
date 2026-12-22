/** Phases a swarm tool call reports while it waits. Keys, not text: the client words them in the user's language. */
export const SWARM_TOOL_PHASES = {
	preparingCopies: "swarm.preparing-copies",
	commandQueued: "swarm.command-queued",
	/** The command got its turn after waiting. */
	commandRunning: "swarm.command-running",
} as const;
