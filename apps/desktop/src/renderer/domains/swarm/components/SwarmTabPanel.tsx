import { useActivityRuntimeIds } from "@domains/activity-panel/registry/context";
import { useActivityTabActivation } from "@domains/activity-panel/registry/activation-context";
import { activityPanelOpenAtom } from "@shared/store/atoms";
import { useSwarmSession } from "@shared/store/swarm-atoms";
import { useNavigate } from "@tanstack/react-router";
import { SWARM_COORDINATOR_ID, SwarmPanelView } from "@vetta-org/theme-ui/swarm";
import { useAtom, useAtomValue } from "jotai";
import { Fragment, useCallback, useEffect, useState } from "react";
import { useSwarmActions } from "../swarm-actions";
import {
	swarmPanelModeAtom,
	useEarlierSwarm,
	useSwarmSessionId,
	useSwarmViewModel,
	useWindowActive,
} from "../swarm-hooks";
import { useSwarmLabels } from "../swarm-labels";
import { SwarmLandingLog } from "./SwarmLandingLog";
import { SwarmSwitcher } from "./SwarmSwitcher";

/**
 * The views sit on the activity panel's surface, not the page background. `.swarm-surface` sets its own
 * default on the same element, so the host override has to be the more specific descendant rule.
 */
const PANEL_SURFACE = "[&_.swarm-surface]:[--swarm-surface:var(--panel)]";

/**
 * The activity panel's swarm tab: board or hive, the landing log, and the end action. A swarm that has
 * ended stays here for review, read-only; an earlier swarm of the session can be picked from the switcher.
 */
export function SwarmTabPanel(): JSX.Element | null {
	const sessionId = useSwarmSessionId(useActivityRuntimeIds());
	const latest = useSwarmSession(sessionId);
	const [pickedId, setPickedId] = useState<string | null>(null);
	const latestId = latest.view?.swarmId;
	// A new swarm, or another session, brings the reader back to the newest one.
	// biome-ignore lint/correctness/useExhaustiveDependencies: the ids are the triggers, not values read here.
	useEffect(() => setPickedId(null), [sessionId, latestId]);
	const earlier = useEarlierSwarm(sessionId, pickedId);
	const state = pickedId ? earlier : latest;
	const model = useSwarmViewModel(state ?? latest);
	const labels = useSwarmLabels();
	const [mode, setMode] = useAtom(swarmPanelModeAtom);
	const [selectedId, setSelectedId] = useState<string | null>(null);
	const actions = useSwarmActions(sessionId);
	const navigate = useNavigate();
	const tabActive = useActivityTabActivation();
	const panelOpen = useAtomValue(activityPanelOpenAtom);
	const windowActive = useWindowActive();

	const members = state?.view?.members;
	const openMember = useCallback(
		(id: string) => {
			// The coordinator's record is this conversation.
			if (id === SWARM_COORDINATOR_ID) return;
			const file = members?.find((member) => member.name === id)?.sessionFile;
			if (file) void navigate({ to: "/viewer/$path", params: { path: encodeURIComponent(file) }, search: { origin: "subagent" } });
		},
		[members, navigate],
	);

	if (!latest.view || !model) return null;
	const shown = state?.view;
	const readOnly = pickedId !== null || latest.view.phase.kind === "ended";
	const ending = shown?.phase.kind === "ending";
	return (
		<div className={`flex min-h-0 flex-1 flex-col ${PANEL_SURFACE}`} data-swarm-panel>
			<SwarmSwitcher
				latestId={latest.view.swarmId}
				latestStartedAt={latest.view.startedAt}
				earlier={latest.view.earlierSwarms}
				value={pickedId}
				onChange={setPickedId}
			/>
			{state && shown ? (
				<Fragment key={shown.swarmId}>
					<SwarmPanelView
						model={model}
						labels={labels}
						mode={mode}
						onModeChange={setMode}
						selectedId={selectedId}
						onSelectMember={setSelectedId}
						onOpenMember={openMember}
						onEndSwarm={readOnly || ending || actions.busy ? undefined : () => void actions.end()}
						motionPaused={!tabActive || !panelOpen || !windowActive}
					/>
					<SwarmLandingLog
						landings={shown.landings}
						readOnly={readOnly}
						busy={actions.busy}
						onUndo={(landingId) => void actions.undoLanding(landingId)}
						onRestore={(landingId) => void actions.restoreDiscard(landingId)}
					/>
				</Fragment>
			) : null}
		</div>
	);
}
