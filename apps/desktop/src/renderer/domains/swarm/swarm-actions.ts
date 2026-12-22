import { showToast } from "@shared/store/toast-atoms";
import type { CodingAgentSwarmEndChoice } from "@vetta/coding-agent/session-extensions";
import { atom, useSetAtom } from "jotai";
import { useCallback, useState } from "react";
import { useTranslation } from "react-i18next";
import { SWARM_UNAVAILABLE_ERROR } from "@/shared/swarm-ipc";

/**
 * The user asked to end a swarm whose workers still hold unlanded changes: the end stage asks what to
 * do with them. Ending the coordinator's way (phase `ending`) opens the same stage on its own.
 */
export const swarmEndRequestAtom = atom<{ readonly sessionId: string } | null>(null);

type ActionResult = { readonly ok: true } | { readonly ok: false; readonly error: string };

export interface SwarmActions {
	readonly busy: boolean;
	/** The input's stop button, also reachable while the queen rests: stops her turn and pauses every worker. */
	readonly pause: () => Promise<boolean>;
	/** Ends the swarm, or opens the end stage when changes have not landed. */
	readonly end: () => Promise<boolean>;
	readonly endWith: (choice: CodingAgentSwarmEndChoice) => Promise<boolean>;
	/** Picks unfinished turns back up, or ends the swarm; works for any pause, a restart's or the user's. */
	readonly resumeAfterRestart: (decision: "continue" | "end") => Promise<boolean>;
	readonly undoLanding: (landingId: string) => Promise<boolean>;
	readonly restoreDiscard: (landingId: string) => Promise<boolean>;
	/** Sends the user's message to one worker without waking the coordinator. */
	readonly directMessage: (worker: string, text: string) => Promise<boolean>;
}

/** Refusals the kernel names, worded for the user; anything else is shown as it came. */
const KNOWN_ERRORS = {
	[SWARM_UNAVAILABLE_ERROR]: "errors.unavailable",
	"swarm-not-running": "errors.notRunning",
	"unknown-member": "errors.unknownWorker",
	"retired-member": "errors.retiredWorker",
} as const satisfies Readonly<Record<string, string>>;

function knownError(error: string): (typeof KNOWN_ERRORS)[keyof typeof KNOWN_ERRORS] | undefined {
	return Object.hasOwn(KNOWN_ERRORS, error) ? KNOWN_ERRORS[error as keyof typeof KNOWN_ERRORS] : undefined;
}

/** The user's swarm actions on one coordinator session; a failure is reported once, as a toast. */
export function useSwarmActions(sessionId: string | null): SwarmActions {
	const { t } = useTranslation("swarm");
	const setEndRequest = useSetAtom(swarmEndRequestAtom);
	const [busy, setBusy] = useState(false);

	const run = useCallback(
		async (
			action: (api: typeof window.vetta.session.swarm, id: string) => Promise<ActionResult>,
			title = t("errors.actionFailed"),
		) => {
			if (!sessionId) return false;
			setBusy(true);
			try {
				const result = await action(window.vetta.session.swarm, sessionId);
				if (result.ok) return true;
				if (result.error === "needs-user-choice") {
					setEndRequest({ sessionId });
					return false;
				}
				const known = knownError(result.error);
				showToast({ variant: "error", title, message: known ? t(known) : result.error });
				return false;
			} catch (error) {
				showToast({ variant: "error", title, message: error instanceof Error ? error.message : String(error) });
				return false;
			} finally {
				setBusy(false);
			}
		},
		[sessionId, setEndRequest, t],
	);

	return {
		busy,
		pause: useCallback(
			() =>
				run(async (_api, id) => {
					await window.vetta.session.abort(id);
					return { ok: true };
				}),
			[run],
		),
		end: useCallback(() => run((api, id) => api.end(id)), [run]),
		endWith: useCallback(
			async (choice) => {
				const ended = await run((api, id) => api.end(id, choice));
				if (ended) setEndRequest(null);
				return ended;
			},
			[run, setEndRequest],
		),
		resumeAfterRestart: useCallback((decision) => run((api, id) => api.resumeAfterRestart(id, decision)), [run]),
		undoLanding: useCallback((landingId) => run((api, id) => api.undoLanding(id, landingId)), [run]),
		restoreDiscard: useCallback((landingId) => run((api, id) => api.restoreDiscard(id, landingId)), [run]),
		directMessage: useCallback(
			(worker, text) =>
				run((api, id) => api.directMessage(id, worker, text), t("errors.directMessageFailed", { worker })),
			[run, t],
		),
	};
}
