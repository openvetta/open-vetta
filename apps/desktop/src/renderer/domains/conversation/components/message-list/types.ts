import type { ConversationParticipantViewModel } from "@shared/conversation";
import type { ChatConversationItem } from "@shared/store/atoms";
import type { MessageListScrollModel } from "../../hooks/useMessageListScrollModel";
import type { ModelSwitchLabel } from "./message-list-derived";
import type { AssistantFoldData, BlockSegment } from "./messageBlockModel";
import type { WorkSegment } from "./progressGroupModel";
import type { ReplySegment } from "./replySegments";

export type { ChatConversationItem };

/** What the viewport derives its list model from. */
export interface MessageListModelInput {
	messages: readonly ChatConversationItem[];
	isStreaming: boolean;
	participants?: readonly ConversationParticipantViewModel[];
}

export interface MessageListModel {
	isStreaming: boolean;
	messages: readonly ChatConversationItem[];
	modelSwitchLabels: Map<string, ModelSwitchLabel>;
	replySegments: ReadonlyMap<string, ReplySegment>;
	scroll: MessageListScrollModel;
	tailMessageId: string | null;
	participants: readonly ConversationParticipantViewModel[];
}

export interface AssistantMessageModel {
	conclusionText: string;
	exportProcessSegments: BlockSegment[];
	foldData: AssistantFoldData | null;
	isCurrentlyStreaming: boolean;
	isPredicting: boolean;
	/** 仍在追加的 thinking block id：该行显示为进行中。 */
	liveThinkingId: string | null;
	segments: WorkSegment[];
	processSegments?: WorkSegment[];
	answerSegments?: WorkSegment[];
	/** `segments` 里收起状态要藏起的分段（见 processFoldModel）；没有最终答案可折时才有。 */
	foldedSegmentKeys?: ReadonlySet<string>;
	/** 折叠条的计数单位是阶段数，而非原始 block 数。 */
	workFoldCount: number;
	durationAvailable: boolean;
	streamingTailIndex: number;
}
