import { ScopeProvider } from "jotai-scope";
import { createContext, type ReactNode, useContext, useMemo } from "react";
import { type SessionMessageSender, useSessionMessageSender } from "../hooks/useSessionMessageSender";
import { CONVERSATION_SCOPED_ATOMS } from "./conversation-scoped-atoms";
import { type SessionAttachmentStatus, type SessionAttachmentTarget, useSessionAttachment } from "./useSessionAttachment";

export interface ScopedConversation extends SessionMessageSender {
	readonly status: SessionAttachmentStatus;
}

const ScopedConversationContext = createContext<ScopedConversation | null>(null);

/**
 * 让里面的输入框与消息流对着 `session`，而不是应用当前打开的会话（ADR-0204）。
 * 里面的组件照常读写会话 atom；同屏可以有多个，互不影响，也不影响主会话。
 */
export function ConversationScope({
	session,
	children,
}: {
	readonly session: SessionAttachmentTarget;
	readonly children: ReactNode;
}): JSX.Element {
	return (
		<ScopeProvider atoms={CONVERSATION_SCOPED_ATOMS}>
			<AttachedConversation session={session}>{children}</AttachedConversation>
		</ScopeProvider>
	);
}

function AttachedConversation({
	session,
	children,
}: {
	readonly session: SessionAttachmentTarget;
	readonly children: ReactNode;
}): JSX.Element {
	const { status, bumpSuggestionToken } = useSessionAttachment(session);
	const { sendMessage, abortMessage, sendQueuedNow } = useSessionMessageSender({ bumpSuggestionToken });
	const value = useMemo(
		() => ({ status, sendMessage, abortMessage, sendQueuedNow }),
		[status, sendMessage, abortMessage, sendQueuedNow],
	);
	return <ScopedConversationContext.Provider value={value}>{children}</ScopedConversationContext.Provider>;
}

/** 所在 ConversationScope 的发送、停止与接入状态。 */
export function useScopedConversation(): ScopedConversation {
	const value = useContext(ScopedConversationContext);
	if (!value) throw new Error("useScopedConversation must be used inside ConversationScope");
	return value;
}
