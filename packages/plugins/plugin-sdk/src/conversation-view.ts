import { type CSSProperties, createContext, createElement, type ReactElement, type ReactNode, useContext } from "react";
import { requireBridge } from "./host-bridge.js";

/** 一个已有的会话。`ctx.conversation.createSession` 的返回值与 `ConversationState` 里都有这两项。 */
export interface ConversationTarget {
	cwd: string;
	sessionPath: string;
}

export interface ConversationProps {
	/**
	 * 要显示哪个会话。省略时跟随用户当前打开的会话；传 `null` 表示暂时没有会话。
	 * 换会话时里面的组件会重新挂载。
	 */
	session?: ConversationTarget | null;
	children?: ReactNode;
}

export interface ConversationMessagesProps {
	className?: string;
	style?: CSSProperties;
	/** 用户气泡的颜色，缺省跟随用户的设置。 */
	bubble?: { background: string; foreground: string };
}

export interface ConversationComposerProps {
	className?: string;
	style?: CSSProperties;
}

export interface ConversationStatus {
	/** `none` 没有会话；`opening` 正在打开，此时已经可以输入；`failed` 打不开，原因见 `error`。 */
	phase: "none" | "opening" | "ready" | "failed";
	error?: string;
	/** `waiting` 等用户回答或授权，`running` agent 在工作，`failed` 上一次回复出错。 */
	activity: "idle" | "running" | "waiting" | "failed";
	/** 此刻状态的一句话，已按界面语言翻译，如「正在读取 a.ts」。没有会话时为空字符串。 */
	label: string;
}

/** Internal: 由宿主的 `Conversation` 提供，供 {@link useConversationStatus} 读取。 */
export const __ConversationStatusContext = createContext<ConversationStatus | null>(null);

/**
 * 在插件界面里放一个真正的对话。它自己不画任何东西，只决定里面的
 * {@link ConversationMessages} 与 {@link ConversationComposer} 对着哪个会话；
 * 位置、大小、外框由插件决定。需要权限 `conversation.embed` 与 Plugin API `^2.26.0`。
 */
export function Conversation(props: ConversationProps): ReactElement {
	return createElement(requireBridge().Conversation, props);
}

/** 宿主的消息流，填满父容器，父容器要有确定的高度。必须放在 {@link Conversation} 里。 */
export function ConversationMessages(props: ConversationMessagesProps): ReactElement {
	return createElement(requireBridge().ConversationMessages, props);
}

/** 宿主的输入框，含附件、模型、`/` 技能、提问与审批。必须放在 {@link Conversation} 里。 */
export function ConversationComposer(props: ConversationComposerProps): ReactElement {
	return createElement(requireBridge().ConversationComposer, props);
}

/** 所在 {@link Conversation} 的状态，变化时重渲染。 */
export function useConversationStatus(): ConversationStatus {
	const status = useContext(__ConversationStatusContext);
	if (!status) throw new Error("useConversationStatus must be used inside <Conversation>");
	return status;
}
