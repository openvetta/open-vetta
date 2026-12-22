import { activeSessionAtom } from "@shared/store/atoms";
import { useSwarmSession } from "@shared/store/swarm-atoms";
import { SwarmTurnCardView } from "@vetta-org/theme-ui/swarm";
import { useAtomValue } from "jotai";
import { type RefObject, useEffect, useRef, useState } from "react";
import { useOpenSwarmPanel, useSwarmViewModel, useWindowActive } from "../swarm-hooks";
import { useSwarmLabels } from "../swarm-labels";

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
 * The swarm's card at the end of the conversation: its goal and progress, with one click to the swarm panel.
 * A conversation that has run a swarm keeps the card, ended or not: it is the way back to the record.
 */
export function SwarmTurnCard({ runtimeId }: { readonly runtimeId: string }): JSX.Element | null {
	const state = useSwarmSession(runtimeId);
	const model = useSwarmViewModel(state);
	const labels = useSwarmLabels();
	const openPanel = useOpenSwarmPanel(useAtomValue(activeSessionAtom)?.cwd);
	const ref = useRef<HTMLDivElement>(null);
	const inViewport = useInViewport(ref);
	const windowActive = useWindowActive();
	if (!model) return null;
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
