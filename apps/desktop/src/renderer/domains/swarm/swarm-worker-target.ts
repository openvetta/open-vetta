import type { SwarmSessionState } from "@shared/store/swarm-atoms";
import { atom, useSetAtom } from "jotai";
import { useCallback } from "react";

/** The worker whose work is on the stage. */
export interface SwarmWorkerTarget {
	readonly sessionId: string;
	readonly worker: string;
	/** An earlier swarm read back for review; without it the session's current swarm is meant. */
	readonly snapshot?: SwarmSessionState;
}

export const swarmWorkerStageAtom = atom<SwarmWorkerTarget | null>(null);

/** Opens a worker's work on the stage; the same stage for every entry (board, hive, reply cards). */
export function useOpenSwarmWorker(
	sessionId: string | null,
	snapshot?: SwarmSessionState | null,
): (worker: string) => void {
	const setTarget = useSetAtom(swarmWorkerStageAtom);
	return useCallback(
		(worker) => {
			if (sessionId) setTarget({ sessionId, worker, ...(snapshot ? { snapshot } : {}) });
		},
		[sessionId, setTarget, snapshot],
	);
}
