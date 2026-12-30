import { pluginConversationOverrideAtom, pluginGrantedPermissionsAtom } from "@shared/store/plugin-atoms";
import { activeSessionCwdAtom, activeSessionPathAtom } from "@shared/store/atoms";
import { createActivityWorkspace } from "@shared/workspace/activity-workspace";
import { useActiveSessionRuntimeIds } from "@shared/workspace/active-session-runtime";
import {
	__ConversationStatusContext,
	type ConversationComposerProps,
	type ConversationMessagesProps,
	type ConversationProps,
	type ConversationStatus,
	type ConversationTarget,
} from "@vetta-org/plugin-sdk";
import { useAtomValue } from "jotai";
import { type CSSProperties, type ReactNode, useCallback, useContext, useEffect, useMemo } from "react";
import { useTranslation } from "react-i18next";
import { useChatDockStatus } from "../../conversation/components/chat-view/useChatDockStatus";
import { DefaultInputBarConnector } from "../../conversation/components/input-bar/DefaultInputBarConnector";
import type { SendInteractionContext } from "../../conversation/components/input-bar/types";
import { ConversationScope, useScopedConversation } from "../../conversation/conversation-scope/ConversationScope";
import { SessionConversation } from "../../conversation/session-conversation/SessionConversation";
import { PluginIdentityContext } from "./plugin-identity";

const PERMISSION = "conversation.embed";
const NO_SESSION: ConversationStatus = { phase: "none", activity: "idle", label: "" };
const DENIED: ConversationStatus = {
	phase: "failed",
	error: `Plugin permission denied: ${PERMISSION}`,
	activity: "idle",
	label: "",
};

/**
 * 经 host bridge 交给插件的对话（plugin-sdk 的 `Conversation` 一组）。
 *
 * 总是套 ConversationScope，对着当前会话时也一样：会话页可能同时挂着，两份输入框不能共用
 * 一个编辑器句柄（ADR-0204）。
 */
export function PluginConversation({ session, children }: ConversationProps): JSX.Element {
	const pluginId = useContext(PluginIdentityContext);
	const permissions = useAtomValue(pluginGrantedPermissionsAtom);
	const allowed = pluginId !== null && (permissions[pluginId]?.includes(PERMISSION) ?? false);
	const current = useCurrentSession();
	const target = session === undefined ? current : session;

	useEffect(() => {
		if (!allowed) console.error(`Plugin ${pluginId ?? "(unknown)"} rendered <Conversation> without "${PERMISSION}".`);
	}, [allowed, pluginId]);

	if (!allowed || !target?.sessionPath) {
		return (
			<__ConversationStatusContext.Provider value={allowed ? NO_SESSION : DENIED}>
				{children}
			</__ConversationStatusContext.Provider>
		);
	}
	const { cwd, sessionPath } = target;
	return (
		<ConversationScope key={`${cwd}\n${sessionPath}`} session={{ cwd, sessionPath }}>
			<ScopedStatus>{children}</ScopedStatus>
		</ConversationScope>
	);
}

/** 用户当前打开的会话。团队会话不是单个会话，嵌不进来。 */
function useCurrentSession(): ConversationTarget | null {
	const cwd = useAtomValue(activeSessionCwdAtom);
	const sessionPath = useAtomValue(activeSessionPathAtom);
	const team = useAtomValue(pluginConversationOverrideAtom);
	return !team && cwd && sessionPath ? { cwd, sessionPath } : null;
}

function ScopedStatus({ children }: { readonly children: ReactNode }): JSX.Element {
	const { status } = useScopedConversation();
	const { tone, label } = useChatDockStatus();
	const error = status.kind === "failed" ? status.message : undefined;
	const value = useMemo<ConversationStatus>(
		() => ({ phase: status.kind, ...(error === undefined ? {} : { error }), activity: tone, label }),
		[error, label, status.kind, tone],
	);
	return <__ConversationStatusContext.Provider value={value}>{children}</__ConversationStatusContext.Provider>;
}

function useStatus(component: string): ConversationStatus {
	const status = useContext(__ConversationStatusContext);
	if (!status) throw new Error(`${component} must be used inside <Conversation>`);
	return status;
}

export function PluginConversationMessages({ className, style, bubble }: ConversationMessagesProps): JSX.Element | null {
	const status = useStatus("ConversationMessages");
	const { t } = useTranslation("chat");
	if (status.phase === "none") return null;
	const colors = bubble
		? ({ "--user-bubble-bg": bubble.background, "--user-bubble-fg": bubble.foreground } as CSSProperties)
		: undefined;
	return (
		<div
			className={`relative flex h-full min-h-0 w-full flex-1 flex-col ${className ?? ""}`}
			style={{ ...colors, ...style }}
			data-vetta-host-surface=""
			data-message-feed-embedded=""
			data-chat-dock-bubble={bubble ? "" : undefined}
		>
			{status.phase === "failed" ? (
				<div className="m-auto max-w-sm px-4 text-center text-[13px] text-muted-foreground" role="alert">
					<p>{t("embeddedConversation.failed")}</p>
					<p className="mt-1 break-words text-xs">{status.error}</p>
				</div>
			) : (
				<ScopedMessages />
			)}
		</div>
	);
}

function useScopedSend() {
	const { sendMessage } = useScopedConversation();
	return useCallback(
		async (overrideText?: string, context?: SendInteractionContext): Promise<void> => {
			await sendMessage(
				overrideText,
				context
					? { interactionId: context.interactionId, streamingBehavior: context.streamingBehavior }
					: undefined,
			);
		},
		[sendMessage],
	);
}

function ScopedMessages(): JSX.Element {
	const { abortMessage } = useScopedConversation();
	const send = useScopedSend();
	const cwd = useAtomValue(activeSessionCwdAtom);
	const sessionPath = useAtomValue(activeSessionPathAtom);
	const runtimeIds = useActiveSessionRuntimeIds();
	const workspace = useMemo(
		() => createActivityWorkspace(sessionPath ?? "embedded:opening", cwd, runtimeIds),
		[cwd, runtimeIds, sessionPath],
	);
	return (
		<SessionConversation
			sessionId={sessionPath}
			workspace={workspace}
			onAbort={() => void abortMessage()}
			onSend={send}
		/>
	);
}

export function PluginConversationComposer({ className, style }: ConversationComposerProps): JSX.Element | null {
	const { phase } = useStatus("ConversationComposer");
	if (phase === "none" || phase === "failed") return null;
	return (
		<div className={`relative w-full shrink-0 ${className ?? ""}`} style={style} data-vetta-host-surface="">
			<ScopedComposer />
		</div>
	);
}

function ScopedComposer(): JSX.Element {
	const { abortMessage, sendQueuedNow } = useScopedConversation();
	const send = useScopedSend();
	return (
		<DefaultInputBarConnector
			contentWidth="message"
			onSend={send}
			onAbort={abortMessage}
			onSendQueued={(runtimeId, id) => void sendQueuedNow(runtimeId, id)}
			workSurface={null}
		/>
	);
}
