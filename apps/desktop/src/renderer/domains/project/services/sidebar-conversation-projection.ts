import type { SessionInfo } from "@shared/store/atoms";

export type SidebarConversationInfo = { readonly kind: "conversation" } & SessionInfo;

export interface SidebarConversationIdentity {
	readonly key: string;
	readonly label: string;
}

export interface SidebarConversationIdentityLabels {
	readonly conversationLabel?: string;
}

/** 侧栏里的会话，最近改动的在前。 */
export function projectSidebarConversations(sessions: readonly SessionInfo[]): SidebarConversationInfo[] {
	return sessions
		.map((session): SidebarConversationInfo => ({ ...session, kind: "conversation" }))
		.sort((left, right) => right.modifiedAt - left.modifiedAt);
}

export function sidebarConversationKey(session: SidebarConversationInfo): string {
	return `conversation:${session.path}`;
}

export function sidebarConversationIdentity(
	session: SidebarConversationInfo,
	labels: SidebarConversationIdentityLabels,
): SidebarConversationIdentity {
	return { key: sidebarConversationKey(session), label: labels.conversationLabel ?? session.firstMessage };
}

export function isSidebarConversationActive(session: SidebarConversationInfo, activeSessionPath: string): boolean {
	return activeSessionPath === session.path;
}
