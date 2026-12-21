import type {
	CodingAgentEarlierSwarmRecord,
	CodingAgentSwarmActionResult,
	CodingAgentSwarmEndChoice,
} from "@vetta/coding-agent/session-extensions";
import type { BoardQuery, Post } from "@vetta/runtime-swarm";

/** Swarm user actions on a coordinator session. The swarm view and post increments arrive as session events. */
export const SWARM_IPC_CHANNELS = {
	BOARD_PAGE: "vetta:session:swarm-board-page",
	READ_EARLIER: "vetta:session:swarm-read-earlier",
	DIRECT_MESSAGE: "vetta:session:swarm-direct-message",
	END: "vetta:session:swarm-end",
	RESUME_AFTER_RESTART: "vetta:session:swarm-resume-after-restart",
	UNDO_LANDING: "vetta:session:swarm-undo-landing",
	RESTORE_DISCARD: "vetta:session:swarm-restore-discard",
	AVAILABLE: "vetta:session:swarm-available",
} as const;

/** The session has no swarm extension: the experiment is off or the scenario cannot run a swarm. */
export const SWARM_UNAVAILABLE_ERROR = "swarm-unavailable";

export interface SwarmBoardPage {
	readonly posts: readonly Post[];
	readonly hasMore: boolean;
}

export type SwarmEndResult =
	| CodingAgentSwarmActionResult
	| { readonly ok: false; readonly error: "needs-user-choice"; readonly workers: readonly string[] };

export interface DesktopSwarmApi {
	/** Whether this session can run a swarm: fixed when the session was created (switch, scenario). */
	available(sessionId: string): Promise<boolean>;
	readBoardPage(sessionId: string, query: BoardQuery): Promise<SwarmBoardPage>;
	/** An earlier swarm of this session, read back whole; null when the session has no such swarm. */
	readEarlier(sessionId: string, swarmId: string): Promise<CodingAgentEarlierSwarmRecord | null>;
	/** The user's `@worker` message; it goes to that worker only, never to the coordinator. */
	directMessage(sessionId: string, worker: string, text: string): Promise<CodingAgentSwarmActionResult>;
	end(sessionId: string, choice?: CodingAgentSwarmEndChoice): Promise<SwarmEndResult>;
	resumeAfterRestart(sessionId: string, decision: "continue" | "end"): Promise<CodingAgentSwarmActionResult>;
	undoLanding(sessionId: string, landingId: string): Promise<CodingAgentSwarmActionResult>;
	restoreDiscard(sessionId: string, landingId: string): Promise<CodingAgentSwarmActionResult>;
}
