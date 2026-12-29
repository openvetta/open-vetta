import { useInViewport, useWindowActive } from "@shared/hooks/useMotionVisibility";
import { activeSessionAtom } from "@shared/store/atoms";
import { isSwarmLive, useSwarmSession } from "@shared/store/swarm-atoms";
import { SwarmTurnCardView } from "@vetta-org/theme-ui/swarm";
import { useAtomValue } from "jotai";
import { useRef } from "react";
import { useOpenSwarmPanel, useSwarmViewModel } from "../swarm-hooks";
import { useSwarmLabels } from "../swarm-labels";

/**
 * The running swarm's card at the end of the conversation: its goal and progress, with one click to the swarm
 * panel. Once the swarm has ended, its line under the turn that finished it (`SwarmRecordLine`) takes over.
 */
export function SwarmTurnCard({ runtimeId }: { readonly runtimeId: string }): JSX.Element | null {
	const state = useSwarmSession(runtimeId);
	const model = useSwarmViewModel(state);
	const labels = useSwarmLabels();
	const openPanel = useOpenSwarmPanel(useAtomValue(activeSessionAtom)?.cwd);
	const ref = useRef<HTMLDivElement>(null);
	const inViewport = useInViewport(ref);
	const windowActive = useWindowActive();
	if (!model || !isSwarmLive(state.view)) return null;
	return (
		<div ref={ref} data-swarm-card>
			<SwarmTurnCardView
				model={model}
				labels={labels}
				onOpen={openPanel}
				motionPaused={!inViewport || !windowActive}
			/>
		</div>
	);
}
