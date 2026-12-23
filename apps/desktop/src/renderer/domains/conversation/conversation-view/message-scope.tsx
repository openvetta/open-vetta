import type { ChatConversationItem } from "@shared/store/chat-atoms";
import { createContext, type ReactNode, useContext } from "react";
import type { ReplySegment } from "../components/message-list/replySegments";

/** The message a template is rendering, with what the row knows about its place in the list. */
export interface ConversationMessageRow {
	readonly message: ChatConversationItem;
	readonly index: number;
	readonly isTail: boolean;
	readonly isLastUserMessage: boolean;
	/** The user has sent another message since: a finished reply keeps only its conclusion in view. */
	readonly isEarlier?: boolean;
	/** Place of an agent message in a reply the agent resumed without a user message. */
	readonly replySegment?: ReplySegment;
}

const MessageRowContext = createContext<ConversationMessageRow | null>(null);

export function ConversationMessageScope({
	row,
	children,
}: {
	readonly row: ConversationMessageRow;
	readonly children: ReactNode;
}) {
	return <MessageRowContext.Provider value={row}>{children}</MessageRowContext.Provider>;
}

export function useMessageRow(part = "Message part"): ConversationMessageRow {
	const row = useContext(MessageRowContext);
	if (!row) throw new Error(`${part} must be rendered inside a <Conversation.Messages> message template`);
	return row;
}

export function useMessage(part?: string): ChatConversationItem {
	return useMessageRow(part).message;
}
