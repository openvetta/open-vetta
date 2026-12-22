import type { WorkingCopyPort } from "@vetta/runtime-node/working-copy";
import { getAppLogger } from "../logger.js";

/** Long enough that a swarm left for a week comes back exactly as it was, undo included. */
const IDLE_MS = 14 * 24 * 60 * 60 * 1000;
/** After start-up has settled, and after the first worktree cleanup. */
const FIRST_RUN_DELAY_MS = 5 * 60 * 1000;
const INTERVAL_MS = 6 * 60 * 60 * 1000;

const log = getAppLogger("working-copies");

/**
 * Removes working copies nobody has used for two weeks (core-model.md「按时清理」). Copies with changes
 * that never landed stay. Returns a stop function.
 */
export function startWorkingCopyCleanup(copies: Pick<WorkingCopyPort, "prune">): () => void {
	const run = (): void => {
		void copies.prune(IDLE_MS).then(
			(forgotten) => {
				if (forgotten.length > 0) log.info("removed idle working copies", { count: forgotten.length });
			},
			(error: unknown) => log.warn("working copy cleanup failed", { error: String(error) }),
		);
	};
	const first = setTimeout(run, FIRST_RUN_DELAY_MS);
	const interval = setInterval(run, INTERVAL_MS);
	first.unref?.();
	interval.unref?.();
	return () => {
		clearTimeout(first);
		clearInterval(interval);
	};
}
