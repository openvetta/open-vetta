import {
	activeInputActionIdsAtom,
	activeInputDraftKeyAtom,
	activeSessionAtom,
	activeSessionStreamingAtom,
	activeToolNamesAtom,
	appshotAttachmentAtom,
	attachedImagesAtom,
	browserCapturesAtom,
	contextCompactionEligibilityAtom,
	contextUsageAtom,
	conversationFeedAtom,
	currentScenarioAtom,
	focusInputRequestAtom,
	inputSegmentsAtom,
	inputValueAtom,
	isCompactingAtom,
	isReloadingMcpAtom,
	knowledgeRetrievalActiveAtom,
	lastTurnUsageAtom,
	mentionedFilesAtom,
	messageNoteEditorAtom,
	messageNotesAtom,
	modelSupportsImagesAtom,
	pendingMessageEditAtom,
	pendingScrollToEntryAtom,
	pendingSessionCreationAtom,
	pendingSessionOpenAtom,
	pendingSessionSendAtom,
	promptAttachmentAtom,
	retryProgressAtom,
	selectedModelAtom,
	sessionExecutionModeAtom,
	submitInputRequestAtom,
} from "@shared/store/atoms";
import { chatStreamOwnerAtom } from "../services/chat-service";

/**
 * 只描述「眼前这一个对话」的状态：是哪个会话、消息流、草稿、模型、上下文用量。
 * 每个 ConversationScope 各持一份，由它们派生的 atom 会自动跟着走；没列在这里的
 * （按 runtimeId / 路径索引的表、项目列表、设置）全应用共享。
 *
 * 新增「当前会话」性质的 atom 要加进来，否则嵌入的对话会读写主会话的那一份。
 */
export const CONVERSATION_SCOPED_ATOMS = [
	activeSessionAtom,
	pendingSessionCreationAtom,
	pendingSessionOpenAtom,
	pendingSessionSendAtom,
	chatStreamOwnerAtom,
	// 消息流与运行状态
	conversationFeedAtom,
	activeSessionStreamingAtom,
	retryProgressAtom,
	isCompactingAtom,
	contextCompactionEligibilityAtom,
	contextUsageAtom,
	lastTurnUsageAtom,
	isReloadingMcpAtom,
	activeToolNamesAtom,
	currentScenarioAtom,
	pendingScrollToEntryAtom,
	// 输入框
	activeInputDraftKeyAtom,
	inputValueAtom,
	inputSegmentsAtom,
	attachedImagesAtom,
	mentionedFilesAtom,
	appshotAttachmentAtom,
	browserCapturesAtom,
	messageNotesAtom,
	messageNoteEditorAtom,
	promptAttachmentAtom,
	pendingMessageEditAtom,
	focusInputRequestAtom,
	submitInputRequestAtom,
	activeInputActionIdsAtom,
	knowledgeRetrievalActiveAtom,
	// 会话设置
	selectedModelAtom,
	modelSupportsImagesAtom,
	sessionExecutionModeAtom,
] as const;
