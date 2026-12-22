import type { ChatTimelineEventViewModel } from "@shared/store/chat-atoms";
import { createContext, type ReactNode, useContext } from "react";
import { CompactionBoundary } from "../components/message-list/TimelineEventViews";
import { useMessageRow } from "./message-scope";

const EventContext = createContext<ChatTimelineEventViewModel | null>(null);

function useEvent(part: string): ChatTimelineEventViewModel {
	const event = useContext(EventContext);
	if (!event) throw new Error(`${part} must be rendered inside <EventMessage.Root>`);
	return event;
}

/** A timeline event in the row of the enclosing `<Conversation.EventMessage>` template. */
function EventMessageRoot({ children }: { readonly children?: ReactNode }) {
	const { message } = useMessageRow("EventMessage.Root");
	if (message.kind !== "event") return null;
	return <EventContext.Provider value={message.event}>{children}</EventContext.Provider>;
}

/** The boundary where earlier history was compacted into a summary. */
function EventMessageCompaction() {
	return useEvent("EventMessage.Compaction").kind === "compaction" ? <CompactionBoundary /> : null;
}

/** Every event kind with its standard presentation. */
function EventMessageBody() {
	return (
		<>
			<EventMessageCompaction />
		</>
	);
}

/** Parts for `<Conversation.EventMessage>` templates (ADR-0147); each renders only its own kind. */
export const EventMessage = {
	Root: EventMessageRoot,
	Compaction: EventMessageCompaction,
	Body: EventMessageBody,
} as const;
