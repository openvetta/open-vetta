import { activeSessionAtom, type ToolCallBlock } from "@shared/store/atoms";
import { useSwarmSession } from "@shared/store/swarm-atoms";
import { SwarmTimelineCardView } from "@vetta-org/theme-ui/swarm";
import { useAtomValue } from "jotai";
import { type RefObject, useEffect, useRef, useState } from "react";
import { useOpenSwarmPanel, useSwarmViewModel, useWindowActive } from "../swarm-hooks";
import { useSwarmLabels } from "../swarm-labels";
import { isSwarmCardAnchor } from "../swarm-timeline";

/** Whether the element is on screen; without IntersectionObserver it counts as visible. */
function useInViewport(ref: RefObject<Element | null>): boolean {
	const [visible, setVisible] = useState(true);
	useEffect(() => {
		const element = ref.current;
		if (!element || typeof IntersectionObserver === "undefined") return;
		const observer = new IntersectionObserver((entries) => setVisible(entries.some((entry) => entry.isIntersecting)));
		observer.observe(element);
		return () => observer.disconnect();
	}, [ref]);
	return visible;
}

/**
 * The swarm's one card in the conversation, under the call that spawned its first worker: live bees,
 * what is busy, blocked and unlanded, and the spend so far. A click opens the swarm tab.
 */
export function SwarmTimelineCard({
	block,
	sessionId,
}: {
	readonly block: ToolCallBlock;
	readonly sessionId: string | null;
}): JSX.Element | null {
	const state = useSwarmSession(sessionId);
	const model = useSwarmViewModel(state);
	const labels = useSwarmLabels();
	const openPanel = useOpenSwarmPanel(useAtomValue(activeSessionAtom)?.cwd);
	const ref = useRef<HTMLDivElement>(null);
	const inViewport = useInViewport(ref);
	const windowActive = useWindowActive();
	if (!model || !state.view || !isSwarmCardAnchor(block, state.view)) return null;
	return (
		<div ref={ref} className="mt-2" data-swarm-card>
			<SwarmTimelineCardView
				model={model}
				labels={labels}
				onOpen={openPanel}
				motionPaused={!inViewport || !windowActive}
			/>
		</div>
	);
}
