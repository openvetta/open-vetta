import type { Static, TSchema } from "@sinclair/typebox";
import type {
	AssistantMessage,
	AssistantMessageEvent,
	Context,
	ImageContent,
	Message,
	streamSimple,
	TextContent,
	Tool,
	ToolResultMessage,
} from "@vetta/ai";

/** Stream function - can return sync or Promise for async config lookup */
export type StreamFn = (
	...args: Parameters<typeof streamSimple>
) => ReturnType<typeof streamSimple> | Promise<ReturnType<typeof streamSimple>>;

/** Hooks around the exact provider-facing context of a model call. */
export interface AgentModelCallLifecycle {
	prepared(context: Readonly<Context>, signal?: AbortSignal): Promise<void> | void;
	completed(
		context: Readonly<Context>,
		message: Readonly<AssistantMessage>,
		signal?: AbortSignal,
	): Promise<void> | void;
	failed(context: Readonly<Context>, error: unknown, signal?: AbortSignal): Promise<void> | void;
}

export type AgentContextCheckpointReason = "model_call" | "assistant_result" | "assistant_error";

export interface AgentContextCheckpointResult {
	/** 本次模型调用使用的消息视图。 */
	readonly messages: readonly AgentMessage[];
	/** 持久压缩成功后，用它替换 Agent Loop 内部上下文；缺省时保持原上下文。 */
	readonly contextMessages?: readonly AgentMessage[];
	/** 仅 assistant_error 检查点使用；true 表示用返回的上下文重试。 */
	readonly retry?: boolean;
}

export interface AgentContextCheckpointRequest {
	readonly reason: AgentContextCheckpointReason;
	readonly messages: readonly AgentMessage[];
	readonly assistantMessage?: AssistantMessage;
	readonly recoveryAttempt: number;
	complete(result?: AgentContextCheckpointResult): void;
	fail(error: unknown): void;
}

export interface AgentLoopLimits {
	/** Optional maximum number of model calls in one run, including recovery and continuation calls. */
	readonly maxModelCalls?: number;
	/** Optional maximum number of tool calls returned by models in one run. */
	readonly maxToolCalls?: number;
	/** Maximum time a host may leave a context checkpoint unresolved. */
	readonly contextCheckpointTimeoutMs?: number;
}

export interface AgentTracingOptions {
	captureContent?: boolean;
	detail?: AgentTracingDetail;
	metadata?: Record<string, unknown>;
	userId?: string;
	sessionId?: string;
	traceName?: string;
	tags?: string[];
	version?: string;
}

export type AgentTracingDetail = "standard" | "agent";

/**
 * Thinking/reasoning level for models that support it.
 * The canonical values are the common ones; the type also accepts any string so a
 * model can declare provider-specific levels (e.g. "none", "max"). "off" disables
 * reasoning. Custom values are passed through to the provider verbatim.
 * Note: "xhigh" is only supported by OpenAI gpt-5.1-codex-max, gpt-5.2, gpt-5.2-codex, gpt-5.3, and gpt-5.3-codex models.
 */
export type ThinkingLevel = "off" | "minimal" | "low" | "medium" | "high" | "xhigh" | (string & {});

/**
 * Extensible interface for custom app messages.
 * Apps can extend via declaration merging:
 *
 * @example
 * ```typescript
 * declare module "@mariozechner/agent" {
 *   interface CustomAgentMessages {
 *     artifact: ArtifactMessage;
 *     notification: NotificationMessage;
 *   }
 * }
 * ```
 */
export interface CustomAgentMessages {
	// Empty by default - apps extend via declaration merging
}

/**
 * AgentMessage: Union of LLM messages + custom messages.
 * This abstraction allows apps to add custom message types while maintaining
 * type safety and compatibility with the base LLM messages.
 */
export type AgentMessage = Message | CustomAgentMessages[keyof CustomAgentMessages];

export interface AgentToolResult<T> {
	// Content blocks supporting text and images
	content: (TextContent | ImageContent)[];
	// Details to be displayed in a UI or logged
	details: T;
	// Protocol-level tool error returned without throwing.
	isError?: boolean;
}

// Callback for streaming tool execution updates
export type AgentToolUpdateCallback<T = any> = (partialResult: AgentToolResult<T>) => void;

// A timing phase reported by a tool via ctx.phase(label) during execution.
// atMs is the offset (in milliseconds) from the tool's startedAt; each phase
// implicitly ends when the next phase starts (or when execution ends).
export interface ToolPhase {
	label: string;
	atMs: number;
}

// Out-of-band runtime hooks made available to a tool's execute() — purely
// metadata reporting, never affects tool result content. Optional fourth-style
// argument so existing tools that don't take ctx keep working.
export interface ToolExecutionContext {
	phase: (label: string) => void;
	/** 当前工具调用发生时的完整 Agent 消息视图，包含触发该调用的 assistant 消息。 */
	readonly messages?: readonly AgentMessage[];
}

// AgentTool extends Tool but adds the execute function
export interface AgentTool<TParameters extends TSchema = TSchema, TDetails = any, TScenario extends string = string>
	extends Tool<TParameters> {
	// A human-readable label for the tool to be displayed in UI
	label: string;
	/**
	 * 工具可用性元数据（由上层消费者解释，agent 库本身不解读）。
	 * - scope_use：允许出现的对话场景 slug 列表。**fail-closed**：缺省/空 = 所有场景都不可用
	 *   （注册但不自动激活，仍可被显式 toggle 开启）。每个工具须显式声明。
	 *   类型默认 `string`（agent-core 不绑定任何场景词汇）；上层消费者可通过 `TScenario`
	 *   传入具体的场景联合（如 coding-agent 的 `ConversationScenario`）拿到补全/防拼写。
	 * - requires：需要的会话能力 slug（如 "knowledge"/"bg-tasks"/"host:ask"）；全满足才激活。
	 * - agent_mode：**已废弃（ADR-0071），无任何运行时语义**。上层消费者（coding-agent）
	 *   既不排序也不过滤，字段仅为容忍既有声明而保留解析。新代码不要写它；想收窄使用
	 *   场景，写进 description 的反向触发段。
	 * - category：功能域分类，仅供分组/UI，不影响激活。
	 */
	scope_use?: readonly TScenario[];
	requires?: string[];
	agent_mode?: readonly string[];
	category?: string;
	execute: (
		toolCallId: string,
		params: Static<TParameters>,
		signal?: AbortSignal,
		onUpdate?: AgentToolUpdateCallback<TDetails>,
		ctx?: ToolExecutionContext,
	) => Promise<AgentToolResult<TDetails>>;
}

/**
 * Events emitted by the Agent for UI updates.
 * These events provide fine-grained lifecycle information for messages, turns, and tool executions.
 */
export type AgentEvent =
	// Agent lifecycle
	| { type: "agent_start" }
	| { type: "agent_end"; messages: AgentMessage[] }
	// Turn lifecycle - a turn is one assistant response + any tool calls/results
	| { type: "turn_start" }
	| { type: "turn_end"; message: AgentMessage; toolResults: ToolResultMessage[] }
	// Message lifecycle - emitted for user, assistant, and toolResult messages
	| { type: "message_start"; message: AgentMessage }
	// Only emitted for assistant messages during streaming
	| { type: "message_update"; message: AgentMessage; assistantMessageEvent: AssistantMessageEvent }
	| { type: "message_end"; message: AgentMessage }
	// Host request-response checkpoint; emitted only when contextCheckpoints is enabled.
	| { type: "context_checkpoint"; request: AgentContextCheckpointRequest }
	// Tool execution lifecycle
	| { type: "tool_execution_start"; toolCallId: string; toolName: string; args: any; startedAt: number }
	| { type: "tool_execution_update"; toolCallId: string; toolName: string; args: any; partialResult: any }
	| { type: "tool_execution_phase"; toolCallId: string; toolName: string; label: string; atMs: number }
	| {
			type: "tool_execution_end";
			toolCallId: string;
			toolName: string;
			result: any;
			isError: boolean;
			startedAt: number;
			durationMs: number;
			phases: ToolPhase[];
	  };
