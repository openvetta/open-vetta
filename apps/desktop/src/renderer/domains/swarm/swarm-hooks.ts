import type { ActivityTabKey } from "@shared/lib/project-profile";
import { shareStructure } from "@shared/lib/share-structure";
import { activityPanelOpenAtom, activityPanelTabByProjectAtom } from "@shared/store/atoms";
import { isSwarmLive, type SwarmSessionState, swarmViewAtom } from "@shared/store/swarm-atoms";
import type { SwarmPanelMode, SwarmViewModel } from "@vetta-org/theme-ui/swarm";
import { atom, useAtomValue, useSetAtom, useStore } from "jotai";
import { atomWithStorage } from "jotai/utils";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { toSwarmViewModel } from "./swarm-view-model-mapping";

export const SWARM_ACTIVITY_TAB: ActivityTabKey = "swarm";

/** The overview is the default; the panel remembers the last view the user picked. */
export const swarmPanelModeAtom = atomWithStorage<SwarmPanelMode>("vetta-swarm-panel-mode", "overview", undefined, {
	getOnInit: true,
});

/**
 * The first of these sessions that has run a swarm, one still running ahead of one that has ended; a
 * conversation's activity panel has one session. An ended swarm stays for review.
 */
export function useSwarmSessionId(sessionIds: readonly string[]): string | null {
	const key = sessionIds.join("\u0000");
	const sessionAtom = useMemo(() => {
		const ids = key ? key.split("\u0000") : [];
		return atom((get) => {
			const views = ids.map((id) => ({ id, view: get(swarmViewAtom(id)) }));
			return (views.find(({ view }) => isSwarmLive(view)) ?? views.find(({ view }) => view !== null))?.id ?? null;
		});
	}, [key]);
	return useAtomValue(sessionAtom);
}

export interface SwarmTabState {
	/** Workers still working or waiting; 0 once the swarm has ended. */
	readonly busy: number;
}

/** What the tab shows about the swarm of these sessions; null when none of them has run one. */
export function useSwarmTabState(sessionIds: readonly string[]): SwarmTabState | null {
	const sessionId = useSwarmSessionId(sessionIds);
	// The whole activity panel re-renders with this hook, so it follows the count alone, not the view.
	const busyAtom = useMemo(
		() =>
			atom((get) => {
				const view = sessionId ? get(swarmViewAtom(sessionId)) : null;
				if (!view) return null;
				if (!isSwarmLive(view)) return 0;
				return view.members.filter(({ state }) => state.kind === "working" || state.kind === "waiting").length;
			}),
		[sessionId],
	);
	const busy = useAtomValue(busyAtom);
	return useMemo(() => (busy === null ? null : { busy }), [busy]);
}

/**
 * An earlier swarm of this session, read once from the session when the user picks it. Null while it
 * loads or when `swarmId` is null; the latest swarm is the session's own state, not read from here.
 */
export function useEarlierSwarm(sessionId: string | null, swarmId: string | null): SwarmSessionState | null {
	const [loaded, setLoaded] = useState<{ readonly key: string; readonly state: SwarmSessionState } | null>(null);
	const key = sessionId && swarmId ? `${sessionId}\u0000${swarmId}` : null;
	useEffect(() => {
		if (!sessionId || !swarmId || !key) return;
		let cancelled = false;
		void window.vetta.session.swarm
			.readEarlier(sessionId, swarmId)
			.then((record) => {
				if (!cancelled && record)
					setLoaded({ key, state: { view: record.view, posts: record.posts, callouts: [] } });
			})
			.catch((error: unknown) => console.warn("[swarm] reading an earlier swarm failed", error));
		return () => {
			cancelled = true;
		};
	}, [key, sessionId, swarmId]);
	return loaded && loaded.key === key ? loaded.state : null;
}

/** Waiting times are shown in whole minutes, so the clock only needs to tick while someone waits. */
function useMinuteClock(ticking: boolean): number {
	const [now, setNow] = useState(() => Date.now());
	useEffect(() => {
		if (!ticking) return;
		setNow(Date.now());
		const timer = window.setInterval(() => setNow(Date.now()), 30_000);
		return () => window.clearInterval(timer);
	}, [ticking]);
	return now;
}

export function useSwarmViewModel(state: SwarmSessionState): SwarmViewModel | null {
	const { t } = useTranslation("swarm");
	const waiting = state.view?.members.some((member) => member.state.kind === "waiting") ?? false;
	const now = useMinuteClock(waiting);
	const previous = useRef<SwarmViewModel | null>(null);
	const model = useMemo(
		() =>
			shareStructure(
				previous.current,
				toSwarmViewModel(state, { now, browserProfile: (profileId) => t("browserProfile", { profileId }) }),
			),
		[now, state, t],
	);
	useEffect(() => {
		previous.current = model;
	}, [model]);
	return model;
}

/** The newest value while `live`; the last one seen live otherwise, so hidden views have nothing to redraw. */
export function useWhileLive<Value>(value: Value, live: boolean): Value {
	const kept = useRef(value);
	useEffect(() => {
		if (live) kept.current = value;
	}, [live, value]);
	return live ? value : kept.current;
}

interface PickedSwarm {
	readonly sessionId: string;
	/** The newest swarm when the pick was made: a newer one brings the reader back to the newest. */
	readonly latestId: string;
	readonly swarmId: string;
}

export const pickedSwarmAtom = atom<PickedSwarm | null>(null);

/** Which earlier swarm the panel shows, null for the newest; picked in the panel or from the conversation. */
export function usePickedSwarm(
	sessionId: string | null,
	latestId: string | undefined,
): readonly [string | null, (swarmId: string | null) => void] {
	const picked = useAtomValue(pickedSwarmAtom);
	const setPicked = useSetAtom(pickedSwarmAtom);
	const pick = useCallback(
		(swarmId: string | null) =>
			setPicked(sessionId && latestId && swarmId && swarmId !== latestId ? { sessionId, latestId, swarmId } : null),
		[latestId, sessionId, setPicked],
	);
	const current = picked && picked.sessionId === sessionId && picked.latestId === latestId ? picked.swarmId : null;
	return [current, pick];
}

/** Opens the panel's swarm tab on one swarm of this session, the newest or an earlier one. */
export function useOpenSwarmRecord(sessionId: string, cwd: string | null | undefined): (swarmId: string) => void {
	const store = useStore();
	const openPanel = useOpenSwarmPanel(cwd);
	return useCallback(
		(swarmId) => {
			const latestId = store.get(swarmViewAtom(sessionId))?.swarmId;
			store.set(pickedSwarmAtom, latestId && latestId !== swarmId ? { sessionId, latestId, swarmId } : null);
			openPanel();
		},
		[openPanel, sessionId, store],
	);
}

/** Opens the activity panel on the swarm tab of this project. */
export function useOpenSwarmPanel(cwd: string | null | undefined): () => void {
	const setPanelOpen = useSetAtom(activityPanelOpenAtom);
	const setTabByProject = useSetAtom(activityPanelTabByProjectAtom);
	return useCallback(() => {
		if (cwd) {
			setTabByProject((previous) => new Map(previous).set(cwd, SWARM_ACTIVITY_TAB));
		}
		setPanelOpen(true);
	}, [cwd, setPanelOpen, setTabByProject]);
}
