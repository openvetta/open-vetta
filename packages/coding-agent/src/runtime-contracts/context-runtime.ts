import type { AgentMessage } from "@vetta/agent-core";
import type { Api, AssistantMessage, Message, Model } from "@vetta/ai";
import type { EcosystemHookRuntime } from "@vetta/ecosystem-adapter/hooks";
import type {
	ContextCompositionReport,
	RuntimeDocumentParticipant,
	RuntimeObservationPublisher,
	SessionNoticeCode,
} from "@vetta/runtime-core";
import type {
	ContextCompositionPublisher,
	ContextStrategy,
	ContextSummaryStrategy,
	ManualContextCompactionRuntime,
	ManualContextCompactionStrategy,
	ModelCallContextTransformer,
	RuntimeSnapshotAcquireContext,
	SessionContextRecord,
	TurnObserver,
} from "@vetta/runtime-core/kernel";
import type {
	CompactionGenerationContext,
	CompactionPreparation,
	CompactionResult,
	CompactionSettings,
} from "../compaction/index.js";
import type { CompactionWorkStateSnapshot } from "../compaction/work-state-recovery.js";
import type { CodingAgentMemoryCompactionPolicy } from "../memory/index.js";
import type { CodingAgentImageTextProjection } from "../model-context/model-call-message-finalizer.js";
import type { CodingAgentCompactionEntry, CodingAgentSessionEntry } from "../sessions/index.js";

export type ContextHookRuntime = Pick<EcosystemHookRuntime, "markSessionStart" | "runPostCompact" | "runPreCompact">;

export interface CodingAgentModelCallFailureRecoveryInput {
	readonly messages: readonly Message[];
	readonly assistantMessage: AssistantMessage;
	readonly recoveryAttempt: number;
	/** 失败的那次模型调用所用的模型；缺省时无法判断"模型不收图片"。 */
	readonly model?: Model<Api>;
}

/** 恢复过程中发现、需要告知用户的非致命情况。 */
export interface CodingAgentModelCallRecoveryNotice {
	readonly code: SessionNoticeCode;
	readonly provider: string;
	readonly modelId: string;
}

export interface CodingAgentModelCallFailureRecoveryResult {
	readonly messages: readonly Message[];
	readonly notice?: CodingAgentModelCallRecoveryNotice;
}

export interface CodingAgentModelCallFailureRecovery {
	recover(
		input: CodingAgentModelCallFailureRecoveryInput,
		signal: AbortSignal,
	): Promise<CodingAgentModelCallFailureRecoveryResult | undefined>;
}

export type CodingAgentPinnedConversationProjection = {
	readonly entryId: string;
	readonly kind: "omit-entry" | "omit-assistant-text";
};

/** Immutable, host-provided prefix captured with the Turn generation. */
export interface CodingAgentPinnedModelContext {
	readonly id: string;
	readonly records: readonly SessionContextRecord[];
	/** Model-only projections for content already represented by the prefix; storage is unchanged. */
	readonly conversationProjections?: readonly CodingAgentPinnedConversationProjection[];
}

export type CodingAgentPinnedModelContextBinder = (
	context: RuntimeSnapshotAcquireContext,
) => CodingAgentPinnedModelContext | undefined | Promise<CodingAgentPinnedModelContext | undefined>;

/** Generates one compaction summary; automatic compaction also passes the conversation's generation context. */
export type CodingAgentCompactionGenerator = (
	preparation: CompactionPreparation,
	model: Model<Api>,
	apiKey: string,
	customInstructions: string | undefined,
	signal: AbortSignal,
	context?: CompactionGenerationContext,
) => Promise<CompactionResult>;

export interface CodingAgentContextRuntimeOptions {
	readonly hookRuntime: ContextHookRuntime;
	readonly resolveApiKey: (model: Model<Api>) => Promise<string | undefined> | string | undefined;
	readonly resolveSettings?: () => CompactionSettings;
	/** The model a call is actually sent to; compaction decisions follow it rather than the Session's snapshot. */
	readonly resolveModelForCall?: (model: Model<Api>) => Model<Api>;
	readonly generateCompaction?: CodingAgentCompactionGenerator;
	readonly extensionRuntime?: CodingAgentCompactionExtensionRuntime;
	readonly memoryRollover?: CodingAgentMemoryCompactionPolicy;
	readonly transformAgentContext?: (
		messages: readonly AgentMessage[],
		signal: AbortSignal,
	) => Promise<readonly AgentMessage[]>;
	readonly bindTransformAgentContext?: (context: RuntimeSnapshotAcquireContext) => {
		transform(messages: readonly AgentMessage[], signal: AbortSignal): Promise<readonly AgentMessage[]>;
		release(): Promise<void> | void;
	};
	readonly bindPinnedModelContext?: CodingAgentPinnedModelContextBinder;
	readonly failureRecovery?: CodingAgentModelCallFailureRecovery;
	/** 默认恢复在模型拒绝图片时用它改为文字识别并让本会话不再发图；缺省则只能省略图片重试。 */
	readonly imageTextProjection?: CodingAgentImageTextProjection;
	readonly now?: () => number;
	/** Time budget for one automatic compaction; past it the Turn continues with the uncompacted context. */
	readonly automaticCompactionTimeoutMs?: number;
	readonly readCompactionWorkState?: () => CompactionWorkStateSnapshot;
	/** Receives privacy-safe Context/Compaction diagnostics; failures are isolated by the publisher. */
	readonly observationPublisher?: RuntimeObservationPublisher;
}

export interface CodingAgentContextUsage {
	readonly tokens: number;
	readonly contextWindow: number;
	readonly percent: number;
	readonly composition?: ContextCompositionReport;
}

export type CodingAgentBoundContextRuntime = Omit<ContextStrategy, "bindForTurn" | "releaseTurnBinding"> &
	Omit<ContextSummaryStrategy, "bindForTurn" | "releaseTurnBinding"> &
	Omit<ManualContextCompactionStrategy, "bindForTurn" | "releaseTurnBinding"> &
	Omit<ModelCallContextTransformer, "bindForTurn" | "releaseTurnBinding"> & {
		releaseTurnBinding?(): Promise<void> | void;
	};

/** Session-local Coding Agent context capability consumed through Runtime Core ports. */
export type CodingAgentContextRuntime = Omit<ContextStrategy, "bindForTurn" | "releaseTurnBinding"> &
	Omit<ContextSummaryStrategy, "bindForTurn" | "releaseTurnBinding"> &
	Omit<ManualContextCompactionRuntime, "bindForTurn" | "releaseTurnBinding"> &
	Omit<ModelCallContextTransformer, "bindForTurn" | "releaseTurnBinding"> &
	TurnObserver &
	ContextCompositionPublisher &
	RuntimeDocumentParticipant & {
		readonly id: string;
		bindForTurn?(
			context: RuntimeSnapshotAcquireContext,
		): Promise<CodingAgentBoundContextRuntime> | CodingAgentBoundContextRuntime;
		releaseTurnBinding?(): Promise<void> | void;
		readUsage(contextWindow: number): CodingAgentContextUsage;
		dispose(): void;
	};

export type CodingAgentContextRuntimeFactory = (options: CodingAgentContextRuntimeOptions) => CodingAgentContextRuntime;

export interface CodingAgentCompactionExtensionRuntime {
	bindForTurn?(
		context: RuntimeSnapshotAcquireContext,
	): CodingAgentCompactionExtensionRuntime | Promise<CodingAgentCompactionExtensionRuntime>;
	releaseTurnBinding?(): Promise<void> | void;
	beforeCompaction(input: {
		readonly preparation: CompactionPreparation;
		readonly branchEntries: readonly CodingAgentSessionEntry[];
		readonly customInstructions?: string;
		readonly signal: AbortSignal;
	}): Promise<
		| {
				readonly cancel?: boolean;
				readonly compaction?: CompactionResult;
		  }
		| undefined
	>;
	afterCompaction(input: {
		readonly compactionEntry: CodingAgentCompactionEntry;
		readonly fromExtension: boolean;
	}): Promise<void>;
}

export interface CodingAgentCompactionRuntimeOptions {
	readonly resolveSettings?: () => CompactionSettings;
	readonly generateCompaction?: CodingAgentCompactionGenerator;
}
