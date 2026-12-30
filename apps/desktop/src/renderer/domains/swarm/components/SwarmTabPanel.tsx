import { useActivityPanelCwd, useActivityRuntimeIds } from "@domains/activity-panel/registry/context";
import { useActivityTabActivation } from "@domains/activity-panel/registry/activation-context";
import { useWindowActive } from "@shared/hooks/useMotionVisibility";
import { resolveLocalFilePath } from "@shared/lib/resolve-local-file-path";
import { pathBasename } from "@shared/lib/utils";
import { activityPanelOpenAtom, filePreviewAtom } from "@shared/store/atoms";
import { standaloneActivityActiveAtom } from "@shared/store/standalone-activity-atoms";
import { useSwarmSession } from "@shared/store/swarm-atoms";
import { SWARM_COORDINATOR_ID, SwarmPanelView } from "@vetta-org/theme-ui/swarm";
import { useAtom, useAtomValue, useSetAtom } from "jotai";
import { useCallback, useMemo, useState } from "react";
import { useSwarmActions } from "../swarm-actions";
import {
	SWARM_ACTIVITY_TAB,
	swarmPanelModeAtom,
	useEarlierSwarm,
	usePickedSwarm,
	useSwarmSessionId,
	useSwarmViewModel,
	useWhileLive,
} from "../swarm-hooks";
import { useSwarmLabels } from "../swarm-labels";
import { useOpenSwarmWorker } from "../swarm-worker-target";
import { SwarmLandingLog } from "./SwarmLandingLog";
import { SwarmSwitcher } from "./SwarmSwitcher";

/**
 * The views sit on the activity panel's surface, not the page background. `.swarm-surface` sets its own
 * default on the same element, so the host override has to be the more specific descendant rule.
 */
const PANEL_SURFACE = "[&_.swarm-surface]:[--swarm-surface:var(--panel)]";

/**
 * The activity panel's swarm tab: overview, board, hive or landings, and the pause and end actions. A swarm that has ended
 * stays here for review, read-only; an earlier swarm of the session can be picked from the switcher.
 */
export function SwarmTabPanel(): JSX.Element | null {
	const sessionId = useSwarmSessionId(useActivityRuntimeIds());
	const tabActive = useActivityTabActivation();
	const standalone = useAtomValue(standaloneActivityActiveAtom) === SWARM_ACTIVITY_TAB;
	// A standalone tab fills the main area whether or not the docked panel is open.
	const panelOpen = useAtomValue(activityPanelOpenAtom) || standalone;
	// Behind another tab or a closed panel there is nothing to see: catch up when shown again.
	const latest = useWhileLive(useSwarmSession(sessionId), tabActive && panelOpen);
	const [pickedId, setPickedId] = usePickedSwarm(sessionId, latest.view?.swarmId);
	const earlier = useEarlierSwarm(sessionId, pickedId);
	const state = pickedId ? earlier : latest;
	const model = useSwarmViewModel(state ?? latest);
	const labels = useSwarmLabels();
	const [mode, setMode] = useAtom(swarmPanelModeAtom);
	const [selectedId, setSelectedId] = useState<string | null>(null);
	const actions = useSwarmActions(sessionId);
	const windowActive = useWindowActive();

	const openWorker = useOpenSwarmWorker(state?.view);
	const openMember = useCallback(
		(id: string) => {
			// The coordinator's record is this conversation.
			if (id !== SWARM_COORDINATOR_ID) openWorker(id);
		},
		[openWorker],
	);

	const cwd = useActivityPanelCwd();
	const setFilePreview = useSetAtom(filePreviewAtom);
	// Over the panel rather than in its file tab, so the reader comes back to the log. Landed paths are
	// relative to the coordinator's directory.
	const openFile = useCallback(
		(files: readonly string[], index: number) =>
			setFilePreview({
				items: files.map((file) => ({ name: pathBasename(file), path: resolveLocalFilePath(file, cwd) })),
				index,
			}),
		[cwd, setFilePreview],
	);

	const shown = state?.view;
	const members = shown?.members;
	const colorIndexes = useMemo(
		() => new Map(members?.map((member) => [member.name, member.colorIndex])),
		[members],
	);

	if (!latest.view || !model) return null;
	const readOnly = pickedId !== null || latest.view.phase.kind === "ended";
	const ending = shown?.phase.kind === "ending";
	return (
		<div className={`flex min-h-0 flex-1 flex-col ${PANEL_SURFACE}`} data-swarm-panel>
			{state && shown ? (
					<SwarmPanelView
						key={shown.swarmId}
						model={model}
						labels={labels}
						mode={mode}
						onModeChange={setMode}
						selectedId={selectedId}
						onSelectMember={setSelectedId}
						onOpenMember={openMember}
						onPauseSwarm={readOnly || ending || actions.busy ? undefined : () => void actions.pause()}
						onResumeSwarm={
							readOnly || ending || actions.busy ? undefined : () => void actions.resumeAfterRestart("continue")
						}
						onEndSwarm={readOnly || ending || actions.busy ? undefined : () => void actions.end()}
						motionPaused={!tabActive || !panelOpen || !windowActive}
						landings={
							shown.landings.length > 0 ? (
								<SwarmLandingLog
									landings={shown.landings}
									colorIndexes={colorIndexes}
									onOpenFile={openFile}
									readOnly={readOnly}
									busy={actions.busy}
									onUndo={(landingId) => void actions.undoLanding(landingId)}
									onRestore={(landingId) => void actions.restoreDiscard(landingId)}
								/>
							) : undefined
						}
						switcher={
							latest.view.earlierSwarms.length > 0 ? (
								<SwarmSwitcher
									latestId={latest.view.swarmId}
									latestStartedAt={latest.view.startedAt}
									earlier={latest.view.earlierSwarms}
									value={pickedId}
									onChange={setPickedId}
								/>
							) : undefined
						}
					/>
			) : null}
		</div>
	);
}
