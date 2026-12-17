import { useActivityRuntimeIds } from "@domains/activity-panel/registry/context";
import { useActivityTabActivation } from "@domains/activity-panel/registry/activation-context";
import { activityPanelOpenAtom } from "@shared/store/atoms";
import { useSwarmSession } from "@shared/store/swarm-atoms";
import { useNavigate } from "@tanstack/react-router";
import { SWARM_COORDINATOR_ID, SwarmPanelView } from "@vetta-org/theme-ui/swarm";
import { useAtom, useAtomValue } from "jotai";
import { useCallback, useState } from "react";
import { useSwarmActions } from "../swarm-actions";
import { swarmPanelModeAtom, useLiveSwarmSessionId, useSwarmViewModel, useWindowActive } from "../swarm-hooks";
import { useSwarmLabels } from "../swarm-labels";
import { SwarmLandingLog } from "./SwarmLandingLog";

/**
 * The views sit on the activity panel's surface, not the page background. `.swarm-surface` sets its own
 * default on the same element, so the host override has to be the more specific descendant rule.
 */
const PANEL_SURFACE = "[&_.swarm-surface]:[--swarm-surface:var(--panel)]";

/** The activity panel's swarm tab: board or hive, the landing log, and the end action. */
export function SwarmTabPanel(): JSX.Element | null {
	const sessionId = useLiveSwarmSessionId(useActivityRuntimeIds());
	const state = useSwarmSession(sessionId);
	const model = useSwarmViewModel(state);
	const labels = useSwarmLabels();
	const [mode, setMode] = useAtom(swarmPanelModeAtom);
	const [selectedId, setSelectedId] = useState<string | null>(null);
	const actions = useSwarmActions(sessionId);
	const navigate = useNavigate();
	const tabActive = useActivityTabActivation();
	const panelOpen = useAtomValue(activityPanelOpenAtom);
	const windowActive = useWindowActive();

	const members = state.view?.members;
	const openMember = useCallback(
		(id: string) => {
			// The coordinator's record is this conversation.
			if (id === SWARM_COORDINATOR_ID) return;
			const file = members?.find((member) => member.name === id)?.sessionFile;
			if (file) void navigate({ to: "/viewer/$path", params: { path: encodeURIComponent(file) }, search: { origin: "subagent" } });
		},
		[members, navigate],
	);

	if (!model || !state.view) return null;
	const ending = state.view.phase.kind === "ending";
	return (
		<div className={`flex min-h-0 flex-1 flex-col ${PANEL_SURFACE}`} data-swarm-panel>
			<SwarmPanelView
				model={model}
				labels={labels}
				mode={mode}
				onModeChange={setMode}
				selectedId={selectedId}
				onSelectMember={setSelectedId}
				onOpenMember={openMember}
				onEndSwarm={ending || actions.busy ? undefined : () => void actions.end()}
				motionPaused={!tabActive || !panelOpen || !windowActive}
			/>
			<SwarmLandingLog
				landings={state.view.landings}
				busy={actions.busy}
				onUndo={(landingId) => void actions.undoLanding(landingId)}
				onRestore={(landingId) => void actions.restoreDiscard(landingId)}
			/>
		</div>
	);
}
