import type { ActivityTabKey } from "@shared/lib/project-profile";
import { activityPanelOpenAtom, activityPanelTabByProjectAtom } from "@shared/store/atoms";
import { isSwarmLive, type SwarmSessionState, swarmSessionAtom, useSwarmSession } from "@shared/store/swarm-atoms";
import type { SwarmPanelMode, SwarmViewModel } from "@vetta-org/theme-ui/swarm";
import { atom, useAtomValue, useSetAtom } from "jotai";
import { atomWithStorage } from "jotai/utils";
import { useCallback, useEffect, useMemo, useState } from "react";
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
			const views = ids.map((id) => ({ id, view: get(swarmSessionAtom(id)).view }));
			return (views.find(({ view }) => isSwarmLive(view)) ?? views.find(({ view }) => view !== null))?.id ?? null;
		});
	}, [key]);
	return useAtomValue(sessionAtom);
}

export interface SwarmTabState {
	readonly ended: boolean;
	/** Workers still working or waiting; 0 once the swarm has ended. */
	readonly busy: number;
}

/** What the tab shows about the swarm of these sessions; null when none of them has run one. */
export function useSwarmTabState(sessionIds: readonly string[]): SwarmTabState | null {
	const view = useSwarmSession(useSwarmSessionId(sessionIds)).view;
	if (!view) return null;
	if (!isSwarmLive(view)) return { ended: true, busy: 0 };
	const busy = view.members.filter((member) => member.state.kind === "working" || member.state.kind === "waiting");
	return { ended: false, busy: busy.length };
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

const isWindowActive = () => document.visibilityState === "visible" && document.hasFocus();

/** The window is in front: swarm animations stop while it is not, like every looping animation. */
export function useWindowActive(): boolean {
	const [active, setActive] = useState(isWindowActive);
	useEffect(() => {
		const sync = () => setActive(isWindowActive());
		window.addEventListener("focus", sync);
		window.addEventListener("blur", sync);
		document.addEventListener("visibilitychange", sync);
		sync();
		return () => {
			window.removeEventListener("focus", sync);
			window.removeEventListener("blur", sync);
			document.removeEventListener("visibilitychange", sync);
		};
	}, []);
	return active;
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
	return useMemo(
		() => toSwarmViewModel(state, { now, browserProfile: (profileId) => t("browserProfile", { profileId }) }),
		[now, state, t],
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
