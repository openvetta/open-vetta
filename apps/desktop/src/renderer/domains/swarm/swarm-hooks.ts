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

/** The board is the default; the panel remembers the last view the user picked. */
export const swarmPanelModeAtom = atomWithStorage<SwarmPanelMode>("vetta-swarm-panel-mode", "board", undefined, {
	getOnInit: true,
});

/** The first of these sessions that runs a swarm; a conversation's activity panel has one session. */
export function useLiveSwarmSessionId(sessionIds: readonly string[]): string | null {
	const key = sessionIds.join("\u0000");
	const liveAtom = useMemo(() => {
		const ids = key ? key.split("\u0000") : [];
		return atom((get) => ids.find((id) => isSwarmLive(get(swarmSessionAtom(id)).view)) ?? null);
	}, [key]);
	return useAtomValue(liveAtom);
}

/** Busy workers of the live swarm among these sessions, for the tab badge; null when none runs a swarm. */
export function useSwarmLiveBusyCount(sessionIds: readonly string[]): number | null {
	const view = useSwarmSession(useLiveSwarmSessionId(sessionIds)).view;
	if (!isSwarmLive(view)) return null;
	return view.members.filter((member) => member.state.kind === "working" || member.state.kind === "waiting").length;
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
