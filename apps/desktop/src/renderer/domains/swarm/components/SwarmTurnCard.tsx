import { activeSessionAtom } from "@shared/store/atoms";
import { chatMessagesAtom } from "@shared/store/chat-atoms";
import { useSwarmSession } from "@shared/store/swarm-atoms";
import { SwarmTurnCardView } from "@vetta-org/theme-ui/swarm";
import { atom, useAtomValue } from "jotai";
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

/** When the user last spoke in the open conversation. One number, so streamed tokens do not re-render the card. */
const lastUserMessageAtAtom = atom((get) => {
	const messages = get(chatMessagesAtom);
	for (let index = messages.length - 1; index >= 0; index -= 1) {
		const message = messages[index];
		if (message?.kind === "user") return message.timestamp ?? 0;
	}
	return 0;
});

/**
 * The swarm's card at the end of the conversation: its goal and progress, with one click to the swarm panel.
 * It stays for as long as the swarm runs. Once the swarm has ended the card closes that turn, and goes when the
 * user moves on; the panel's swarm tab keeps the record.
 */
export function SwarmTurnCard({ sessionId }: { readonly sessionId: string }): JSX.Element | null {
	const state = useSwarmSession(sessionId);
	const model = useSwarmViewModel(state);
	const labels = useSwarmLabels();
	const openPanel = useOpenSwarmPanel(useAtomValue(activeSessionAtom)?.cwd);
	const lastUserMessageAt = useAtomValue(lastUserMessageAtAtom);
	const ref = useRef<HTMLDivElement>(null);
	const inViewport = useInViewport(ref);
	const windowActive = useWindowActive();
	const phase = state.view?.phase;
	if (!model || !phase || (phase.kind === "ended" && lastUserMessageAt > phase.at)) return null;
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
