import type { ChatAgentMessageViewModel } from "@shared/store/chat-atoms";
import type { Usage } from "@vetta/ai/protocol";
import { useThemeSurface } from "@vetta-org/theme-sdk/appearance";
import { cn } from "@vetta-org/ui/utils";
import { ThemeSurface } from "@vetta-org/theme-ui/appearance/ThemeSurface";
import { AssistantMessage as AssistantMessagePrimitive } from "@vetta-org/theme-ui/chat/AssistantMessageView";
import { Message } from "@vetta-org/theme-ui/chat/MessageView";
import { MessageLayout } from "@vetta-org/theme-ui/chat/MessageLayoutView";
import { FoldAway } from "@vetta-org/theme-ui/shared/FoldAway";
import { useAtomValue } from "jotai";
import { createContext, type ReactNode, useContext, useId, useMemo } from "react";
import { useTranslation } from "react-i18next";
import { MessageCardsHost } from "../components/MessageCardsHost";
import { CopyButton, formatTime, RelativeTimeLabel } from "../components/message-list/MessageActions";
import { SegmentRenderer } from "../components/message-list/MessageBlockSegments";
import { MessageTokenUsage } from "../components/message-list/MessageTokenUsage";
import type { ReplySegment } from "../components/message-list/replySegments";
import { useExpansion } from "../components/message-list/expansionStore";
import { segmentKey } from "../components/message-list/messageBlockModel";
import { workSegmentKey } from "../components/message-list/progressGroupModel";
import { formatTurnDuration } from "../components/message-list/turnDuration";
import type { AssistantMessageModel } from "../components/message-list/types";
import { WorkSegmentRenderer } from "../components/message-list/WorkSegmentRenderer";
import { useAssistantMessageModel } from "../hooks/useAssistantMessageModel";
import { AgentMessageWakeHeader } from "./agent-wake-header";
import { useConversationFeed } from "./feed";
import { useMessageRow } from "./message-scope";
import { ConversationUsagesContext } from "./usages";

/** What an agent message is rendered from, however its root obtained it. */
export interface AgentMessageInput {
	readonly message: ChatAgentMessageViewModel;
	readonly isTail: boolean;
	/** The conversation has a running Turn. */
	readonly isStreaming: boolean;
	readonly exportMode?: boolean;
	readonly pendingLabel?: string;
	readonly predicting?: boolean;
	readonly sessionUsages?: readonly Usage[];
	/** Place in a reply the agent resumed without a user message; absent for a reply of one message. */
	readonly replySegment?: ReplySegment;
}

type FoldState =
	| {
			readonly kind: "streaming";
			readonly count: number;
			readonly startedAt: number | undefined;
			readonly waitingForFirstActivity: boolean;
	  }
	| { readonly kind: "complete"; readonly count: number; readonly exportPanelId: string | undefined };

interface AgentMessageState {
	readonly input: AgentMessageInput;
	readonly model: AssistantMessageModel;
	readonly expanded: boolean;
	readonly toggleExpanded: () => void;
	readonly exportFoldPanelId: string | undefined;
	readonly labels: AgentMessageLabels;
	readonly isAwaitingFirstActivity: boolean;
	readonly awaitingLabel: string;
	readonly fold: FoldState | null;
	/** Usage shown with the reply: the whole reply's on its last message. */
	readonly usages: readonly Usage[];
	readonly showTokenUsage: boolean;
	readonly hasActions: boolean;
}

type AgentMessageLabels = ReturnType<typeof useAgentMessageLabels>;

function useAgentMessageLabels(stopped: boolean) {
	const { t } = useTranslation("chat");
	return useMemo(() => {
		const phrases = t("messageList.streamingPhrases", { returnObjects: true });
		return {
			processing: t("messageList.assistantMessage.processing"),
			waiting: t("messageList.assistantMessage.waiting"),
			preparing: t("messageList.assistantMessage.preparing"),
			predicting: t("messageList.assistantMessage.predicting"),
			streamingFold: (elapsed: number) =>
				t("messageList.assistantFoldTip.streaming", {
					duration: formatTurnDuration(elapsed, t),
				}),
			waitingFold: (elapsed: number) =>
				t("messageList.assistantFoldTip.waiting", {
					duration: formatTurnDuration(elapsed, t),
				}),
			// 被折走的过程里一个阶段都没有（例如只有零散的单次调用）时，不说数量。
			expandFold: (count: number) =>
				stopped
					? t("messageList.assistantFoldTip.stopped")
					: count === 0
					? t("messageList.assistantFoldTip.work.expandZero")
					: t("messageList.assistantFoldTip.work.expand", { count }),
			collapseFold: (count: number) =>
				stopped
					? t("messageList.assistantFoldTip.stopped")
					: count === 0
					? t("messageList.assistantFoldTip.work.collapseZero")
					: t("messageList.assistantFoldTip.work.collapse", { count }),
			doneFold: t("messageList.assistantFoldTip.done", { defaultValue: "完成" }),
			streamingPhrases: Array.isArray(phrases) ? (phrases as string[]) : [],
		};
	}, [t, stopped]);
}

function useAgentMessageInputState(input: AgentMessageInput): AgentMessageState {
	const { message, exportMode = false } = input;
	// 展开态外置：Virtuoso 会卸载滚出视窗的高条目，组件内 state 会被清掉。
	// 中间过程从一开始就默认合上，进行中与完成后共用这一个开关，用户点折叠条展开。
	const [expanded, toggleExpanded] = useExpansion(`fold:${message.id}`, false);
	const generatedId = useId();
	const exportFoldPanelId = exportMode ? `export-assistant-fold-${generatedId}` : undefined;
	const model = useAssistantMessageModel({
		expanded,
		exportMode,
		isStreaming: input.isStreaming,
		isTailMessage: input.isTail,
		message,
		predicting: input.predicting ?? false,
	});
	const labels = useAgentMessageLabels(message.phase === "aborted" || message.phase === "failed");
	const foldedCount = model.foldedSegmentKeys?.size ?? 0;
	const hasBlocks = message.blocks.length > 0;
	const isAwaitingFirstActivity = model.isCurrentlyStreaming && !hasBlocks && (message.text?.length ?? 0) === 0;
	const awaitingLabel =
		input.pendingLabel ?? (message.modelRequestStartedAt === undefined ? labels.preparing : labels.waiting);
	const fold: FoldState | null = model.isCurrentlyStreaming
		? {
				kind: "streaming",
				count: foldedCount,
				startedAt:
					(isAwaitingFirstActivity ? message.modelRequestStartedAt : undefined) ??
					message.startedAt ??
					message.timestamp,
				waitingForFirstActivity: isAwaitingFirstActivity,
			}
		: model.foldData || foldedCount > 0
			? { kind: "complete", count: model.workFoldCount, exportPanelId: exportFoldPanelId }
			: null;
	const usages = input.replySegment?.replyUsages ?? message.usages ?? [];
	const showTokenUsage = !exportMode && usages.length > 0;
	return {
		input,
		model,
		expanded,
		toggleExpanded,
		exportFoldPanelId,
		labels,
		isAwaitingFirstActivity,
		awaitingLabel,
		fold,
		usages,
		showTokenUsage,
		hasActions: model.conclusionText.length > 0 || showTokenUsage,
	};
}

const AgentMessageContext = createContext<AgentMessageState | null>(null);

function useAgentMessagePart(part: string): AgentMessageState {
	const state = useContext(AgentMessageContext);
	if (!state) throw new Error(`${part} must be rendered inside <AgentMessage.Root>`);
	return state;
}

/**
 * Renders an agent message from explicit input, outside a conversation feed
 * (export, standalone previews). Inside `<Conversation.AgentMessage>` use
 * `<AgentMessage.Root>`, which takes the same input from the row and the feed.
 */
export function AgentMessageProvider({
	input,
	children,
}: {
	readonly input: AgentMessageInput;
	readonly children: ReactNode;
}) {
	const state = useAgentMessageInputState(input);
	const surface = useThemeSurface("chat.assistantMessage");
	return (
		<AgentMessageContext.Provider value={state}>
			<Message.Root>
				<MessageLayout.Incoming
					className={cn("group/agent-message", surface?.rootClassName)}
					data-theme-surface-root="chat.assistantMessage">
					<ThemeSurface slot="chat.assistantMessage" />
					<MessageLayout.IncomingSurface>{children}</MessageLayout.IncomingSurface>
				</MessageLayout.Incoming>
			</Message.Root>
		</AgentMessageContext.Provider>
	);
}

/** Whether the conversation's Runtime is predicting the next prompt; read only by the tail reply. */
function useFeedPredicting(isTail: boolean): boolean {
	const feed = useConversationFeed("AgentMessage.Root");
	const predicting = useAtomValue(feed.predicting);
	return isTail && predicting;
}

/** An agent reply in the row of the enclosing `<Conversation.AgentMessage>` template. */
function AgentMessageRoot({ children }: { readonly children?: ReactNode }) {
	const row = useMessageRow("AgentMessage.Root");
	const feed = useConversationFeed("AgentMessage.Root");
	const isStreaming = useAtomValue(feed.streaming);
	const predicting = useFeedPredicting(row.isTail);
	const sessionUsages = useContext(ConversationUsagesContext);
	const message = row.message.kind === "agent" ? row.message : null;
	if (!message) return null;
	const awaitingOutput =
		message.phase === "pending" || (message.phase === "streaming" && message.blocks.length === 0 && !message.text);
	return (
		<AgentMessageProvider
			input={{
				message,
				isTail: row.isTail,
				isStreaming,
				predicting,
				sessionUsages,
				...(awaitingOutput && feed.pendingLabel ? { pendingLabel: feed.pendingLabel } : {}),
				...(row.replySegment ? { replySegment: row.replySegment } : {}),
			}}
		>
			{children}
		</AgentMessageProvider>
	);
}

/** What woke the agent, on a message that continues a reply; an ordinary reply starts with its content. */
function AgentMessageHeader() {
	const { input, model, labels, isAwaitingFirstActivity, awaitingLabel } = useAgentMessagePart("AgentMessage.Header");
	const resumes = input.replySegment?.resumes;
	if (!resumes) return null;
	return (
		<AgentMessageWakeHeader
			message={input.message}
			previousEndedAt={resumes.previousEndedAt}
			durationAvailable={model.durationAvailable}
			status={model.isCurrentlyStreaming ? (isAwaitingFirstActivity ? awaitingLabel : labels.processing) : undefined}
		/>
	);
}

/** The work summary bar: elapsed time while running, then a toggle for the process steps. */
function AgentMessageFold() {
	const { fold, expanded, toggleExpanded, labels } = useAgentMessagePart("AgentMessage.Fold");
	if (fold?.kind === "streaming") {
		return (
			<AssistantMessagePrimitive.Fold
				state="streaming"
				count={fold.count}
				expanded={expanded}
				startedAt={fold.startedAt}
				waitingForFirstActivity={fold.waitingForFirstActivity}
				onToggle={toggleExpanded}
				labels={labels}
			/>
		);
	}
	if (fold?.kind === "complete") {
		return (
			<AssistantMessagePrimitive.Fold
				state="complete"
				count={fold.count}
				expanded={expanded}
				onToggle={toggleExpanded}
				exportPanelId={fold.exportPanelId}
				labels={labels}
			/>
		);
	}
	return null;
}

/** Thinking, tool calls and text of the reply, grouped into work segments. */
function AgentMessageContent() {
	const { input, model, expanded, labels, exportFoldPanelId, isAwaitingFirstActivity } =
		useAgentMessagePart("AgentMessage.Content");
	const { message, exportMode = false } = input;
	const {
		segments,
		processSegments,
		answerSegments,
		exportProcessSegments,
		streamingTailIndex,
		isCurrentlyStreaming,
		liveThinkingId,
		foldData,
		foldedSegmentKeys,
	} = model;
	if (message.blocks.length === 0) {
		if (isAwaitingFirstActivity) return null;
		return (
			<div
				data-tail-content=""
				className="text-[14px] leading-[1.6] text-foreground"
				style={{ whiteSpace: "pre-wrap", wordBreak: "break-word" }}
			>
				{message.text || "…"}
			</div>
		);
	}

	const hasFoldedProcess =
		!exportMode && !isCurrentlyStreaming && Boolean(foldData) && (processSegments?.length ?? 0) > 0;
	const inlineSegments = hasFoldedProcess ? (answerSegments ?? segments) : segments;

	return (
		// 消息流据此让新行从状态标签上方逐渐露出（message-feed/tail-stage）。
		<div className="flex flex-col gap-0.5" data-tail-content="">
			{exportProcessSegments.length > 0 && (
				<div id={exportFoldPanelId} data-export-collapse-panel="" hidden className="flex flex-col gap-0.5">
					{exportProcessSegments.map((segment) => (
						<SegmentRenderer
							key={`export-${segmentKey(segment)}`}
							segment={segment}
							exportMode
						/>
					))}
				</div>
			)}
			{hasFoldedProcess && expanded ? (
				<AssistantMessagePrimitive.ProcessContainer completedLabel={labels.doneFold}>
					{processSegments?.map((segment) => (
						<WorkSegmentRenderer
							key={workSegmentKey(segment)}
							segment={segment}
							isStreamingTail={false}
							isLiveActivity={false}
							liveThinkingId={null}
							animateIn={false}
							exportMode={exportMode}
						/>
					))}
				</AssistantMessagePrimitive.ProcessContainer>
			) : null}
			{/* 进行中与完成后渲染在同一个位置：回复结束时答案不重挂。 */}
			{inlineSegments.map((segment, index) => {
				const key = workSegmentKey(segment);
				const isLast = isCurrentlyStreaming && index === inlineSegments.length - 1;
				return (
					<FoldAway key={key} folded={!expanded && (foldedSegmentKeys?.has(key) ?? false)}>
						<WorkSegmentRenderer
							segment={segment}
							isStreamingTail={index === streamingTailIndex}
							isLiveActivity={isLast}
							liveThinkingId={liveThinkingId}
							animateIn={isLast}
							exportMode={exportMode}
						/>
					</FoldAway>
				);
			})}
		</div>
	);
}

/** Rotating phrases under a reply that is producing output. */
/** Running status below the content: what the reply waits for, then rotating phrases, in one place. */
function AgentMessageStreamingIndicator() {
	const { input, model, isAwaitingFirstActivity, awaitingLabel, labels } = useAgentMessagePart(
		"AgentMessage.StreamingIndicator",
	);
	if (!model.isCurrentlyStreaming) return null;
	// The wake header already names what a resumed message waits for.
	if (isAwaitingFirstActivity && input.replySegment?.resumes) return null;
	return (
		<div className="mt-2 flex items-center">
			<AssistantMessagePrimitive.StreamingIndicator
				phrases={isAwaitingFirstActivity ? [awaitingLabel] : labels.streamingPhrases}
			/>
		</div>
	);
}

/**
 * Footer of a finished reply; hidden while it runs, when none of its parts apply, and on
 * a message the reply continues after (the reply's last message carries it).
 */
function AgentMessageActions({ children }: { readonly children?: ReactNode }) {
	const { model, input } = useAgentMessagePart("AgentMessage.Actions");
	if (model.isCurrentlyStreaming || input.replySegment?.continued) return null;
	return (
		<MessageLayout.Footer asChild>
			<div className="gap-2 [&:not(:has(>:not(:empty)))]:hidden">{children}</div>
		</MessageLayout.Footer>
	);
}

/** One row of reply actions (copy, usage, then time); collapses when empty. */
function AgentMessageActionBar({ children }: { readonly children?: ReactNode }) {
	return <div className="flex items-center gap-1 empty:hidden">{children}</div>;
}

/** Copies the reply's conclusion (its final text, without the process steps). */
function AgentMessageCopyAction() {
	const { model } = useAgentMessagePart("AgentMessage.CopyAction");
	if (model.conclusionText.length === 0) return null;
	return <CopyButton getText={() => model.conclusionText} />;
}

/** How long ago the reply ended, next to its other actions. */
function AgentMessageTime() {
	const { input, hasActions } = useAgentMessagePart("AgentMessage.Time");
	const endedAt = input.message.endedAt ?? input.message.timestamp;
	if (!hasActions || !endedAt) return null;
	return <RelativeTimeLabel endedAt={endedAt} />;
}

/**
 * When the reply started and how long it took. Shown only while the pointer (or focus) is on
 * the reply; it keeps its place, so nothing shifts. An export has no hover and always shows it.
 */
function AgentMessageTiming() {
	const { t } = useTranslation("chat");
	const { input, model } = useAgentMessagePart("AgentMessage.Timing");
	const { message, exportMode, replySegment } = input;
	const parts = [
		message.timestamp ? formatTime(message.timestamp) : "",
		// A resumed message already states its duration in the wake header.
		model.durationAvailable && !replySegment?.resumes ? formatTurnDuration(message.durationSeconds ?? 0, t) : "",
	].filter(Boolean);
	if (parts.length === 0) return null;
	return (
		<Message.Meta
			data-reply-timing=""
			className={cn(
				"whitespace-nowrap",
				!exportMode &&
					"opacity-0 transition-opacity duration-150 group-focus-within/agent-message:opacity-100 group-hover/agent-message:opacity-100",
			)}
		>
			{parts.join(" · ")}
		</Message.Meta>
	);
}

/** Tokens and cost of the reply, compared with the whole conversation. */
function AgentMessageTokenUsage() {
	const { input, usages, showTokenUsage } = useAgentMessagePart("AgentMessage.TokenUsage");
	if (!showTokenUsage) return null;
	return <MessageTokenUsage usages={usages} sessionUsages={input.sessionUsages} />;
}

/** Shown on the newest reply while the Runtime predicts the next prompt. */
function AgentMessagePredictingStatus() {
	const { model, labels } = useAgentMessagePart("AgentMessage.PredictingStatus");
	if (!model.isPredicting) return null;
	return <AssistantMessagePrimitive.PredictingStatus label={labels.predicting} />;
}

/** Plugin and subagent cards produced by the reply. */
function AgentMessageCards() {
	const { input } = useAgentMessagePart("AgentMessage.Cards");
	return (
		<MessageLayout.AfterBody asChild>
			<div>
				<MessageCardsHost message={input.message} />
			</div>
		</MessageLayout.AfterBody>
	);
}

/** The standard layout of a reply, for templates that only add to or wrap it. */
export function AgentMessageBody() {
	return (
		<>
			<AgentMessageHeader />
			<AgentMessageFold />
			<div>
				<AgentMessageContent />
			</div>
			<AgentMessageStreamingIndicator />
			<AgentMessageActions>
				<AgentMessageActionBar>
					<AgentMessageCopyAction />
					<AgentMessageTokenUsage />
					<AgentMessageTime />
					<AgentMessageTiming />
				</AgentMessageActionBar>
				<AgentMessagePredictingStatus />
			</AgentMessageActions>
			<AgentMessageCards />
		</>
	);
}

/** Parts for `<Conversation.AgentMessage>` templates (ADR-0147). */
export const AgentMessage = {
	Root: AgentMessageRoot,
	Header: AgentMessageHeader,
	Fold: AgentMessageFold,
	Content: AgentMessageContent,
	StreamingIndicator: AgentMessageStreamingIndicator,
	Actions: AgentMessageActions,
	ActionBar: AgentMessageActionBar,
	CopyAction: AgentMessageCopyAction,
	Time: AgentMessageTime,
	Timing: AgentMessageTiming,
	TokenUsage: AgentMessageTokenUsage,
	PredictingStatus: AgentMessagePredictingStatus,
	Cards: AgentMessageCards,
	Body: AgentMessageBody,
} as const;

/** The reply rendered by the enclosing `<AgentMessage.Root>`, for custom parts. */
export function useAgentMessage(): ChatAgentMessageViewModel {
	return useAgentMessagePart("useAgentMessage").input.message;
}
