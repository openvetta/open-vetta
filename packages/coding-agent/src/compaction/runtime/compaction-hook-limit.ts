import type { HookDispatchOutcome } from "@vetta/ecosystem-adapter/hooks";

/**
 * Automatic compaction hooks run while a model call waits. Ecosystem hooks may be configured to run
 * for ten minutes, longer than Runtime Core allows a context checkpoint, so compaction caps them.
 */
export const AUTOMATIC_COMPACTION_HOOK_TIME_LIMIT_MS = 60_000;

/**
 * Runs one compaction hook dispatch for at most `limitMs`. A hook that runs longer is aborted and
 * treated as if it had returned nothing, so it can neither block nor stop the compaction by hanging.
 */
export async function runCompactionHook(
	dispatch: (signal: AbortSignal) => Promise<HookDispatchOutcome>,
	signal: AbortSignal,
	limitMs = AUTOMATIC_COMPACTION_HOOK_TIME_LIMIT_MS,
): Promise<HookDispatchOutcome | undefined> {
	const limit = new AbortController();
	const timer = setTimeout(() => limit.abort(new Error(`Compaction hook exceeded ${limitMs}ms`)), limitMs);
	const hookSignal = AbortSignal.any([signal, limit.signal]);
	try {
		return await untilAborted(dispatch(hookSignal), hookSignal);
	} catch (error) {
		if (limit.signal.aborted && !signal.aborted) return undefined;
		throw error;
	} finally {
		clearTimeout(timer);
	}
}

/** Settles with the signal's reason as soon as it aborts, even when the work ignores the signal. */
export function untilAborted<T>(work: Promise<T> | T, signal: AbortSignal): Promise<T> {
	if (signal.aborted) return Promise.reject(signal.reason);
	return new Promise<T>((resolve, reject) => {
		const onAbort = () => reject(signal.reason);
		signal.addEventListener("abort", onAbort, { once: true });
		Promise.resolve(work)
			.then(resolve, reject)
			.finally(() => signal.removeEventListener("abort", onAbort));
	});
}
