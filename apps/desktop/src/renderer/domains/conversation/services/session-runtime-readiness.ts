import {
	type ActiveSession,
	activeSessionAtom,
	pendingSessionCreationAtom,
	pendingSessionOpenAtom,
} from "@shared/store/atoms";
import { getDefaultStore } from "jotai";

type JotaiStore = ReturnType<typeof getDefaultStore>;
type SessionTransition = { kind: "creation"; interactionId: string } | { kind: "open"; interactionId: string };

function getPendingTransition(store: JotaiStore): SessionTransition | null {
	const pendingOpen = store.get(pendingSessionOpenAtom);
	if (pendingOpen) return { kind: "open", interactionId: pendingOpen.interactionId };
	const pendingCreation = store.get(pendingSessionCreationAtom);
	return pendingCreation ? { kind: "creation", interactionId: pendingCreation.interactionId } : null;
}

function transitionStillPending(transition: SessionTransition, store: JotaiStore): boolean {
	if (transition.kind === "open") {
		return store.get(pendingSessionOpenAtom)?.interactionId === transition.interactionId;
	}
	return store.get(pendingSessionCreationAtom)?.interactionId === transition.interactionId;
}

/**
 * Returns the Runtime for the session that owned the user interaction.
 *
 * A pending transition is an internal ordering boundary, never a UI permission.
 * Calls made while it exists wait for that exact transition. If a newer open
 * supersedes it, the result is null so the old action cannot leak into the new
 * active session.
 */
export function getSessionRuntimeWhenReady(store: JotaiStore = getDefaultStore()): Promise<ActiveSession | null> {
	const transition = getPendingTransition(store);
	if (!transition) return Promise.resolve(store.get(activeSessionAtom));

	return new Promise((resolve) => {
		let settled = false;
		const unsubscribers: Array<() => void> = [];
		const finish = (session: ActiveSession | null): void => {
			if (settled) return;
			settled = true;
			for (const unsubscribe of unsubscribers) unsubscribe();
			resolve(session);
		};
		const check = (): void => {
			if (transitionStillPending(transition, store)) return;
			// Another transition means the interaction's original target lost the
			// newest-wins race. Never redirect the operation to that newer target.
			if (getPendingTransition(store)) {
				finish(null);
				return;
			}
			finish(store.get(activeSessionAtom));
		};

		unsubscribers.push(
			store.sub(activeSessionAtom, check),
			store.sub(pendingSessionCreationAtom, check),
			store.sub(pendingSessionOpenAtom, check),
		);
		check();
	});
}
