import {
	type AgentExecutionEvent,
	type AgentRunResult,
	type RuntimeToolDefinition as AgentRuntimeToolDefinition,
	AgentToolExecutionError,
	type AgentTurnRequest,
	runAgentTurn,
	type StreamFn,
	salvageTextToolCalls,
} from "@vetta/agent-core";
import {
	type AIErrorDetails,
	type Api,
	type AssistantMessage,
	type AssistantMessageEvent,
	adaptApiProvider,
	type Context,
	createToolArgumentValidator,
	decodeToolProxyStream,
	encodeToolProxy,
	type Message,
	type Model,
	type ModelStreamResponse,
	streamSimple,
	type Tool,
	type ToolCall,
	type Type,
} from "@vetta/ai";
import type { RuntimeFailure } from "../failure-contract.js";
import { runtimeFailureFromAIErrorDetails } from "../failure-projection.js";
import type { RuntimeMessageEnvelope } from "../runtime-execution-observation.js";
import type { RuntimeSessionObservationEvent } from "../session-observation.js";
import type { AgentCoreTurnEngineOptions } from "./agent-core-turn-engine-options.js";
import { AgentEngineTelemetry } from "./agent-engine-telemetry.js";
import { AgentEventDeliveryBarrier } from "./agent-event-delivery-barrier.js";
import {
	createContextCompositionLifecycle,
	wrapStreamFnWithModelCallLifecycle,
} from "./context-composition-lifecycle.js";
import type {
	ContinuationMessage,
	ModelCallFrame,
	ModelCallSideRequestFactory,
	QueuedSessionInput,
	RuntimeToolDefinition,
	RuntimeToolResult,
	SessionContextRecord,
	TurnEngineEvent,
	TurnEnginePort,
	TurnEngineRequest,
} from "./contracts.js";
import { KERNEL_ERROR_CODES, TurnExecutionError, turnProtocolError } from "./errors.js";
import { withPromptCacheDiagnostics } from "./model-call-diagnostics.js";
import { composeModelCallSystemPrompt, resolveModelCallFrame } from "./model-call-frame.js";
import { createReviewedModelResponse } from "./reviewed-model-response.js";
import { RuntimeToolExecutionError } from "./tool-execution-error.js";

const DEFAULT_MAX_RECOVERY_ATTEMPTS = 100;
const DEFAULT_CHECKPOINT_TIMEOUT_MS = 300_000;
type RuntimeInputSchema = ReturnType<typeof Type.Unsafe<Record<string, unknown>>>;

export class StatelessAgentCoreTurnEngine implements TurnEnginePort {
	constructor(private readonly options: AgentCoreTurnEngineOptions) {}

	async *execute(request: TurnEngineRequest): AsyncIterable<TurnEngineEvent> {
		request.signal.throwIfAborted();
		const model = request.modelBinding?.model ?? this.options.model;
		if (!model) throw turnProtocolError("Agent Core turn requires a model binding");

		const identities = new WeakMap<object, RuntimeMessageEnvelope>();
		const messages = request.contextMessages
			? hydrateMessages(request.contextMessages, identities)
			: [...request.messages];
		const telemetry = new AgentEngineTelemetry({
			tracer: this.options.tracer,
			tracing: this.options.tracing,
			sessionId: request.sessionId,
			turnId: request.turnId,
			observations: request.snapshot.observationPublisher,
			model,
			messages,
			toolCount: (request.initialModelCallFrame?.tools ?? request.snapshot.tools).size,
		});
		const eventDelivery = new AgentEventDeliveryBarrier();
		try {
			const execution = this.createRequest(request, model, messages, identities, telemetry, eventDelivery);
			const run = runAgentTurn(execution);
			const projector = new AgentEventProjector(request.initialMessages ?? [], identities);

			for await (const event of run.events) {
				telemetry.observe(event);
				for (const projected of projector.project(event)) yield projected;
				eventDelivery.recordConsumption();
			}

			const result = await run.result;
			telemetry.finish(result);
			if (result.status !== "completed") throw runFailure(result);
			const assistant = result.lastAssistantMessage;
			if (!assistant) throw turnProtocolError("agent-core completed without an assistant message");
			if (assistant.stopReason === "error") {
				const failure = assistant.failure ? runtimeFailureFromAIErrorDetails(assistant.failure) : undefined;
				throw new TurnExecutionError({
					code: failure?.code ?? "PROVIDER_ERROR",
					message:
						failure?.message ?? assistant.errorMessage?.trim() ?? "Provider returned an assistant error response",
					retryable: failure?.retryable ?? false,
					origin: "provider",
					...(failure?.details ? { details: failure.details } : {}),
				});
			}
			yield { type: "completed", stopReason: assistant.stopReason };
		} catch (error) {
			telemetry.fail(error);
			throw error;
		}
	}

	private createRequest(
		request: TurnEngineRequest,
		model: Model<Api>,
		messages: readonly Message[],
		identities: WeakMap<object, RuntimeMessageEnvelope>,
		telemetry: AgentEngineTelemetry,
		eventDelivery: AgentEventDeliveryBarrier,
	): AgentTurnRequest {
		let initialFrame = request.initialModelCallFrame;
		let currentFrame = initialFrame;
		const inputQueue = request.inputQueue;
		const frames = new Map<number, ModelCallFrame>();
		const toolsByCall = new Map<number, readonly AgentRuntimeToolDefinition[]>();
		let userInputRevision = 0;
		const policyMessages = new WeakSet<object>();
		const consumeQueuedInputs = async (inputs: readonly QueuedSessionInput[], signal: AbortSignal) => {
			const consumed = await this.consumeQueuedInputs(inputs, request, identities, eventDelivery, signal);
			userInputRevision += consumed.filter(
				(message) => identities.get(message)?.kind !== "context" && !policyMessages.has(message),
			).length;
			return consumed;
		};
		const lifecycle = request.snapshot.contextCompositionPublisher
			? createContextCompositionLifecycle({
					turnId: request.turnId,
					snapshotId: request.snapshot.id,
					model,
					publisher: request.snapshot.contextCompositionPublisher,
					readFrame: () => currentFrame,
					input: request.input,
				})
			: undefined;
		const resolveFrame = async (modelCallIndex: number, frameMessages: readonly Message[], signal: AbortSignal) => {
			// 预先编译的首个 Frame 不知道之后才并入的用户输入，已有新输入时重新编译。
			const frame =
				(userInputRevision === 0 ? initialFrame : undefined) ??
				(await resolveModelCallFrame(request.snapshot, {
					sessionId: request.sessionId,
					turnId: request.turnId,
					signal,
					input: request.input,
					messages: toRuntimeMessages(frameMessages, identities),
					modelBinding: request.modelBinding ?? {
						model,
						reasoning: this.options.streamOptions?.reasoning,
					},
					userInputRevision,
				}));
			initialFrame = undefined;
			currentFrame = frame;
			frames.set(modelCallIndex, frame);
			return frame;
		};

		const composeContext = async (
			frame: ModelCallFrame,
			callMessages: readonly Message[],
			tools: readonly AgentRuntimeToolDefinition[],
			signal: AbortSignal,
		): Promise<Context> => {
			const runtimeMessages = toRuntimeMessages(callMessages, identities);
			const finalizedMessages = request.snapshot.modelCallMessageFinalizer
				? [
						...(await request.snapshot.modelCallMessageFinalizer.finalize(
							{
								sessionId: request.sessionId,
								turnId: request.turnId,
								messages: runtimeMessages,
								modelBinding: request.modelBinding ?? {
									model,
									reasoning: this.options.streamOptions?.reasoning,
								},
							},
							signal,
						)),
					]
				: runtimeMessages;
			// instructionOverride 替换整段 Prompt，Frame 上算出的稳定前缀长度随即失效，必须丢弃。
			const stableLength = request.instructionOverride ? 0 : frame.systemPromptStableLength;
			const promptCacheSystemPromptBlocks = request.instructionOverride
				? undefined
				: frame.promptCacheSystemPromptBlocks;
			const context: Context = {
				systemPrompt: composeModelCallSystemPrompt({
					instructions: request.instructionOverride ?? frame.instructions,
				}),
				...(stableLength !== undefined ? { systemPromptStableLength: stableLength } : {}),
				...(promptCacheSystemPromptBlocks ? { promptCacheSystemPromptBlocks } : {}),
				messages: finalizedMessages,
				// Unlisted tools stay executable, but the provider only ever sees the advertised ones.
				tools: tools.filter(({ name }) => frame.tools.has(name)).map(toModelTool),
			};
			// Everything downstream of here, diagnostics included, sees the request as the provider gets it.
			return frame.toolProxy ? encodeToolProxy(context, frame.toolProxy) : context;
		};
		/** The proxy is a wire detail: whoever reads a response sees the real tool names. */
		const decodeResponse = (frame: ModelCallFrame, response: Awaited<ReturnType<StreamFn>>) =>
			frame.toolProxy ? decodeToolProxyStream(response, frame.toolProxy) : response;
		const frameStreamOptions = (frame: ModelCallFrame) => ({
			...this.options.streamOptions,
			...(request.modelBinding ? { reasoning: request.modelBinding.reasoning } : {}),
			sessionId: request.sessionId,
			...(frame.promptCacheKey ? { promptCacheKey: frame.promptCacheKey } : {}),
		});
		const resolveApiKey = async () =>
			request.modelBinding?.credential
				? await request.modelBinding.credential.resolve()
				: this.options.resolveApiKey
					? await this.options.resolveApiKey(model)
					: await this.options.getApiKey?.(model.provider);
		const sideRequestFactory = (modelCallIndex: number): ModelCallSideRequestFactory | undefined => {
			const frame = frames.get(modelCallIndex);
			const tools = toolsByCall.get(modelCallIndex);
			if (!frame || !tools) return undefined;
			return async (sideMessages, signal) => {
				const context = await composeContext(frame, sideMessages, tools, signal);
				const streamOptions = frameStreamOptions(frame);
				const apiKey = await resolveApiKey();
				// Side requests skip the model-call lifecycle: they are not part of the visible Turn.
				const stream = this.options.streamFn ?? streamSimple;
				return {
					context,
					stream: async ({ maxTokens, signal: streamSignal }) =>
						decodeResponse(
							frame,
							await stream(model, context, {
								...streamOptions,
								...(maxTokens === undefined ? {} : { maxTokens }),
								apiKey: apiKey || this.options.streamOptions?.apiKey,
								signal: streamSignal,
							}),
						),
				};
			};
		};

		return {
			messages,
			limits: resolveLimits(this.options.limits),
			signal: request.signal,
			observer: () => eventDelivery.recordEmission(),
			resolveTools: async ({ modelCallIndex, messages: frameMessages, signal }) => {
				const frame = await resolveFrame(modelCallIndex, frameMessages, signal);
				const tools = [...frame.tools.values(), ...(frame.unlistedTools?.values() ?? [])].map((tool) =>
					toAgentTool(tool, request, identities),
				);
				toolsByCall.set(modelCallIndex, tools);
				return tools;
			},
			resolveModelCall: async ({ modelCallIndex, messages: callMessages, tools, signal }) => {
				const frame = frames.get(modelCallIndex);
				if (!frame) throw turnProtocolError(`Missing model-call frame at index ${modelCallIndex}`);
				currentFrame = frame;
				const review = await request.snapshot.replyReviewer?.open({
					sessionId: request.sessionId,
					turnId: request.turnId,
					signal,
				});
				const effectiveStreamOptions = { ...frameStreamOptions(frame), signal };
				const providerStream: StreamFn = async (...args) => {
					// Context reports and credentials are preparation; only this boundary
					// means the provider is being invoked. Preserve lifecycle event order.
					await eventDelivery.waitForCurrentDelivery(signal);
					signal.throwIfAborted();
					await request.reportObservation?.({ type: "model.request.started", modelCallIndex, source: "agent" });
					signal.throwIfAborted();
					return decodeResponse(frame, await (this.options.streamFn ?? streamSimple)(...args));
				};
				const streamFn = lifecycle ? wrapStreamFnWithModelCallLifecycle(lifecycle, providerStream) : providerStream;
				const requestReply = async (
					requestMessages: readonly Message[],
					stream: StreamFn,
					retry?: number,
				): Promise<ModelStreamResponse> => {
					const context = await composeContext(frame, requestMessages, tools, signal);
					const generation = telemetry.startGeneration(context, effectiveStreamOptions, retry);
					const apiKey = await resolveApiKey();
					const response = await (async () => {
						try {
							const source = await stream(model, context, {
								...effectiveStreamOptions,
								apiKey: apiKey || this.options.streamOptions?.apiKey,
							});
							return await adaptApiProvider({
								api: model.api,
								stream: () => source,
								streamSimple: () => source,
							}).stream({ model, context });
						} catch (error) {
							generation.failed(error);
							throw error;
						}
					})();
					const diagnosedResponse = withPromptCacheDiagnostics(response, context);
					return {
						events: diagnosedResponse.events,
						...(diagnosedResponse.metadata ? { metadata: diagnosedResponse.metadata } : {}),
						result: diagnosedResponse.result.then(
							(assistant) => {
								if (request.snapshot.salvageTextToolCalls?.length) {
									salvageTextToolCalls(assistant, context.tools, request.snapshot.salvageTextToolCalls);
								}
								generation.completed(assistant);
								return assistant;
							},
							(error: unknown) => {
								generation.failed(error);
								throw error;
							},
						),
					};
				};
				const response = await requestReply(callMessages, streamFn);
				let retries = 0;
				return {
					callId: `${request.turnId}:model-call:${modelCallIndex + 1}`,
					snapshotId: request.snapshot.id,
					response: review
						? createReviewedModelResponse({
								first: response,
								review,
								// Like side requests, retries stay out of the lifecycle: the context report must keep
								// describing the conversation, which never contains the withheld replies.
								retry: async (transcript) =>
									requestReply(
										[...callMessages, ...transcript],
										async (...args) =>
											decodeResponse(frame, await (this.options.streamFn ?? streamSimple)(...args)),
										++retries,
									),
								signal,
							})
						: response,
				};
			},
			toolPolicy: {
				authorize: async ({ call, signal }) => {
					const authorized = await request.snapshot.toolPolicy.authorize(
						{
							sessionId: request.sessionId,
							turnId: request.turnId,
							toolName: call.name,
							input: call.arguments,
						},
						signal,
					);
					if (!authorized) throw new Error(`Tool execution denied by policy: ${call.name}`);
				},
			},
			checkpoint:
				request.checkpoint || request.snapshot.modelCallContextTransformer
					? async (checkpointRequest, signal) => {
							await eventDelivery.waitForCurrentDelivery(signal);
							let checkpointMessages = toRuntimeMessages(checkpointRequest.messages, identities);
							if (checkpointRequest.reason === "model_call" && request.snapshot.modelCallContextTransformer) {
								checkpointMessages = [
									...(await request.snapshot.modelCallContextTransformer.transform(
										{
											sessionId: request.sessionId,
											turnId: request.turnId,
											messages: checkpointMessages,
											messageEnvelopes: toRuntimeMessageEnvelopes(checkpointRequest.messages, identities),
											modelBinding: request.modelBinding ?? {
												model,
												reasoning: this.options.streamOptions?.reasoning,
											},
										},
										signal,
									)),
								];
							}
							const prepareSideRequest = sideRequestFactory(checkpointRequest.modelCallIndex);
							const result = await request.checkpoint?.(
								{
									reason: checkpointRequest.reason,
									messages: checkpointMessages,
									modelCallIndex: checkpointRequest.modelCallIndex,
									assistantMessage: checkpointRequest.assistantMessage,
									recoveryAttempt: checkpointRequest.recoveryAttempt,
									...(prepareSideRequest ? { prepareSideRequest } : {}),
								},
								signal,
							);
							if (!result) {
								return checkpointRequest.reason === "model_call" ? { messages: checkpointMessages } : undefined;
							}
							return {
								messages: result.messages,
								contextMessages: result.contextMessageEnvelopes
									? hydrateMessages(result.contextMessageEnvelopes, identities)
									: result.contextMessages,
								retry: result.retry,
							};
						}
					: undefined,
			takeSteeringMessages: inputQueue
				? async ({ signal }) =>
						consumeQueuedInputs(
							inputQueue.takeSteeringInputs?.() ?? inputQueue.takeSteering().map((message) => ({ message })),
							signal,
						)
				: undefined,
			...(inputQueue?.hasPendingSteering
				? { hasPendingSteering: () => inputQueue.hasPendingSteering?.() ?? false }
				: {}),
			takeContextMessages: inputQueue?.takeAsyncContext
				? async ({ signal }) => {
						// 先等前置事件落盘再从 AgentSession 取走续跑上下文，确保等待期间触发 cancel() 时
						// 未落盘的 continuation waiters 仍由 Session 持有并被正确拒绝，而非随 cancelled turn 误 resolve。
						await eventDelivery.waitForCurrentDelivery(signal);
						signal.throwIfAborted();
						const context = inputQueue.takeAsyncContext?.() ?? [];
						return context.length > 0 ? consumeQueuedInputs([{ context }], signal) : [];
					}
				: undefined,
			takeContinuationMessages:
				inputQueue || request.snapshot.continuationPolicy
					? async ({ messages: continuationMessages, signal }) => {
							const policyEntries =
								(await request.snapshot.continuationPolicy?.collect({
									sessionId: request.sessionId,
									turnId: request.turnId,
									signal,
									messages: toRuntimeMessages(continuationMessages, identities),
									modelBinding: request.modelBinding,
								})) ?? [];
							const continuations = policyEntries.map((entry) => {
								if (!isContinuationMessage(entry)) return entry;
								identities.set(entry.message, {
									kind: "message",
									message: entry.message,
									origin: { kind: "continuation", source: entry.source },
								});
								return entry.message;
							});
							if (!inputQueue) return continuations;
							// 仍借队列做排序与节流（用户 follow-up 优先、one-at-a-time），但标记为
							// internal：这是内部控制信号，不该出现在面向用户的队列投影里。
							for (const message of continuations) policyMessages.add(message);
							inputQueue.enqueueFollowUps(continuations, { internal: true });
							return consumeQueuedInputs(
								inputQueue.takeFollowUpInputs?.() ?? inputQueue.takeFollowUps().map((message) => ({ message })),
								signal,
							);
						}
					: undefined,
		};
	}

	private async consumeQueuedInputs(
		inputs: readonly QueuedSessionInput[],
		request: TurnEngineRequest,
		identities: WeakMap<object, RuntimeMessageEnvelope>,
		eventDelivery: AgentEventDeliveryBarrier,
		signal: AbortSignal,
	): Promise<Message[]> {
		const preparedInputs = await Promise.all(
			inputs.map(async (input): Promise<QueuedSessionInput | undefined> => {
				if (!input.request) return input;
				const preparer = request.snapshot.inputRequestPreparer;
				if (!preparer) throw new Error("Runtime snapshot does not provide an input request preparer");
				const prepared = await preparer.prepare(input.request, {
					sessionId: request.sessionId,
					turnId: request.turnId,
					signal,
					queueing: true,
					modelBinding: request.modelBinding,
				});
				if (prepared.action !== "continue") return undefined;
				return input.request.messageId && !prepared.input.messageId
					? { ...prepared.input, messageId: input.request.messageId }
					: prepared.input;
			}),
		);
		const admittedInputs = preparedInputs.filter((input): input is QueuedSessionInput => input !== undefined);
		for (const input of admittedInputs) {
			if (input.message && input.messageId) {
				identities.set(input.message, { kind: "message", message: input.message, messageId: input.messageId });
			}
		}
		const context = admittedInputs.flatMap((input) => input.context ?? []);
		if (context.length > 0 && request.appendQueuedContext) {
			// appendQueuedContext 直接写回会话存储，必须先等此前发出的事件完成落盘并推进
			// state.version，避免与主事件循环并发写冲突或打乱因果顺序。
			await eventDelivery.waitForCurrentDelivery(signal);
			signal.throwIfAborted();
			await request.appendQueuedContext(context);
		}
		return admittedInputs.flatMap((input) => {
			const contextMessages = (input.context ?? []).map((record) => {
				const message = contextRecordToUserMessage(record);
				identities.set(message, { kind: "context", record, timestamp: message.timestamp });
				return message;
			});
			return [...contextMessages, ...(input.message ? [input.message] : [])];
		});
	}
}

class AgentEventProjector {
	private currentAssistant?: AssistantMessage;
	private toolResults: Message[] = [];
	private turnStarted = false;
	private assistantMessageStarted = false;
	private terminalAssistantError = false;
	private modelCallIndex = -1;
	private readonly runMessages: RuntimeMessageEnvelope[] = [];

	constructor(
		private readonly initialMessages: readonly RuntimeMessageEnvelope[],
		private readonly identities: WeakMap<object, RuntimeMessageEnvelope>,
	) {}

	project(event: AgentExecutionEvent): TurnEngineEvent[] {
		if (event.type === "run_start") {
			this.turnStarted = true;
			return [
				{ type: "execution_observation", observation: { type: "agent.start" } },
				{ type: "observation", observation: lifecycle("agent_start") },
				{ type: "execution_observation", observation: { type: "turn.start" } },
				{ type: "observation", observation: lifecycle("turn_start") },
				...this.initialMessages.flatMap((message) => messageLifecycle(message)),
			];
		}
		if (event.type === "model_call_start") {
			this.modelCallIndex += 1;
			this.assistantMessageStarted = false;
			this.terminalAssistantError = false;
			return this.startNextTurnIfNeeded();
		}
		if (event.type === "model_event") return this.projectModelEvent(event.event);
		if (event.type === "assistant_message") {
			this.currentAssistant = event.message;
			const envelope = toRuntimeMessageEnvelope(event.message, this.identities);
			if (event.message.stopReason === "error") {
				this.terminalAssistantError = true;
			}
			this.runMessages.push(envelope);
			return [
				...(!this.assistantMessageStarted
					? [{ type: "execution_observation", observation: { type: "message.start", message: envelope } } as const]
					: []),
				...(envelope
					? [{ type: "execution_observation", observation: { type: "message.end", message: envelope } } as const]
					: []),
				{
					type: "message",
					message: event.message,
					...(event.failure ? { failure: runtimeFailureFromAI(event.failure) } : {}),
					...messageIdentity(event.message, this.identities),
				},
			];
		}
		if (event.type === "input_message") {
			const envelope = toRuntimeMessageEnvelope(event.message, this.identities);
			this.runMessages.push(envelope);
			return [
				...this.finishTurn(),
				...this.startTurn(),
				...(envelope ? messageLifecycle(envelope) : []),
				// 排队输入随附的 context 记录已由 appendQueuedContext 以
				// context.appended 落盘；此处再发 message 事件会双份持久化。
				...(envelope.kind === "context"
					? []
					: [
							{
								type: "message",
								message: event.message,
								...messageIdentity(event.message, this.identities),
							} as const,
						]),
			];
		}
		if (event.type === "tool_execution_start") {
			return [
				{
					type: "execution_observation",
					observation: {
						type: "tool.execution.start",
						toolCallId: event.call.id,
						toolName: event.call.name,
						args: event.call.arguments,
						startedAt: event.startedAt,
					},
				},
				{
					type: "observation",
					observation: {
						type: "tool.start",
						toolCallId: event.call.id,
						toolName: event.call.name,
						args: event.call.arguments,
						startedAt: event.startedAt,
						source: "tool",
					},
				},
			];
		}
		if (event.type === "tool_execution_update") {
			return [
				{
					type: "execution_observation",
					observation: {
						type: "tool.execution.update",
						toolCallId: event.call.id,
						toolName: event.call.name,
						args: event.call.arguments,
						partialResult: event.update,
					},
				},
				{
					type: "observation",
					observation: {
						type: "tool.update",
						toolCallId: event.call.id,
						toolName: event.call.name,
						partialResult: event.update,
						source: "tool",
					},
				},
			];
		}
		if (event.type === "tool_execution_phase") {
			return [
				{
					type: "execution_observation",
					observation: {
						type: "tool.execution.phase",
						toolCallId: event.call.id,
						toolName: event.call.name,
						label: event.phase.label,
						atMs: event.phase.atMs,
					},
				},
				{
					type: "observation",
					observation: {
						type: "tool.phase",
						toolCallId: event.call.id,
						toolName: event.call.name,
						label: event.phase.label,
						atMs: event.phase.atMs,
						source: "tool",
					},
				},
			];
		}
		if (event.type === "tool_execution_finish") {
			this.toolResults.push(event.result);
			const result: RuntimeToolResult = {
				content: event.result.content,
				details: event.result.details,
				isError: event.result.isError,
			};
			const envelope = toRuntimeMessageEnvelope(event.result, this.identities);
			this.runMessages.push(envelope);
			return [
				{
					type: "execution_observation",
					observation: {
						type: "tool.execution.end",
						toolCallId: event.call.id,
						toolName: event.call.name,
						result,
						isError: event.result.isError,
						startedAt: event.startedAt,
						durationMs: event.durationMs,
						phases: event.phases,
					},
				},
				{
					type: "observation",
					observation: {
						type: "tool.end",
						toolCallId: event.call.id,
						toolName: event.call.name,
						isError: event.result.isError,
						result,
						startedAt: event.startedAt,
						durationMs: event.durationMs,
						phases: event.phases,
						source: "tool",
					},
				},
				...(envelope ? messageLifecycle(envelope) : []),
				{ type: "message", message: event.result },
			];
		}
		if (event.type === "run_finish") {
			if (this.terminalAssistantError) {
				return [
					{
						type: "execution_observation",
						observation: {
							type: "agent.end",
							messages: [...this.initialMessages, ...this.runMessages],
						},
					},
				];
			}
			return [
				...this.finishTurn(),
				{
					type: "execution_observation",
					observation: {
						type: "agent.end",
						messages: [...this.initialMessages, ...this.runMessages],
					},
				},
				{ type: "observation", observation: lifecycle("agent_end") },
			];
		}
		return [];
	}

	private projectModelEvent(event: AssistantMessageEvent): TurnEngineEvent[] {
		const rawObservation: TurnEngineEvent = {
			type: "observation",
			observation: {
				type: "assistant.event",
				modelCallIndex: Math.max(this.modelCallIndex, 0),
				event,
				source: "agent",
			},
		};
		if (event.type === "start") {
			this.assistantMessageStarted = true;
			const envelope = toRuntimeMessageEnvelope(event.partial, this.identities);
			return [
				...(envelope
					? [{ type: "execution_observation", observation: { type: "message.start", message: envelope } } as const]
					: []),
				rawObservation,
			];
		}
		if (
			event.type === "text_start" ||
			event.type === "text_delta" ||
			event.type === "text_end" ||
			event.type === "thinking_start" ||
			event.type === "thinking_delta" ||
			event.type === "thinking_end" ||
			event.type === "toolcall_start" ||
			event.type === "toolcall_delta" ||
			event.type === "toolcall_end"
		) {
			const envelope = toRuntimeMessageEnvelope(event.partial, this.identities);
			const projected: TurnEngineEvent[] = envelope
				? [
						{
							type: "execution_observation",
							observation: { type: "message.update", message: envelope, assistantMessageEvent: event },
						},
					]
				: [];
			projected.push(rawObservation);
			return projected;
		}
		return [rawObservation];
	}

	private startNextTurnIfNeeded(): TurnEngineEvent[] {
		if (!this.currentAssistant) return [];
		return [...this.finishTurn(), ...this.startTurn()];
	}

	private startTurn(): TurnEngineEvent[] {
		this.turnStarted = true;
		return [
			{ type: "execution_observation", observation: { type: "turn.start" } },
			{ type: "observation", observation: lifecycle("turn_start") },
		];
	}

	private finishTurn(): TurnEngineEvent[] {
		if (!this.turnStarted || !this.currentAssistant) return [];
		const message = this.currentAssistant;
		const toolResults = this.toolResults.filter(
			(result): result is Extract<Message, { role: "toolResult" }> => result.role === "toolResult",
		);
		this.currentAssistant = undefined;
		this.toolResults = [];
		this.turnStarted = false;
		// 这一轮的调用都已收口，键数记录不再有用；不清就是一条按会话时长增长的泄漏。
		return [
			{
				type: "execution_observation",
				observation: { type: "turn.end", message, toolResults },
			},
			{ type: "observation", observation: lifecycle("turn_end") },
		];
	}
}

function toAgentTool(
	tool: RuntimeToolDefinition,
	request: TurnEngineRequest,
	identities: WeakMap<object, RuntimeMessageEnvelope>,
): AgentRuntimeToolDefinition<RuntimeInputSchema, unknown | undefined> {
	const parameters = tool.inputSchema as unknown as RuntimeInputSchema;
	const validateInput = tool.validateInput;
	const boundValidateInput = validateInput
		? (input: Record<string, unknown>) => validateInput(input)
		: bindRuntimeValidationInput(tool.name, createToolArgumentValidator(tool.inputSchema));
	return {
		name: tool.name,
		description: tool.description,
		inputSchema: parameters,
		validateInput: boundValidateInput,
		async execute(input, context) {
			try {
				const result = await tool.execute({
					sessionId: request.sessionId,
					turnId: request.turnId,
					toolCallId: context.toolCallId,
					input,
					messages: toRuntimeMessages(context.messages, identities),
					signal: context.signal,
					onUpdate: (update) =>
						context.onUpdate({ content: update.content, details: update.details, isError: update.isError }),
					reportPhase: context.reportPhase,
					throwIfSuperseded: context.throwIfSuperseded,
				});
				return {
					content: [...result.content],
					details: result.details,
					...(result.isError === undefined ? {} : { isError: result.isError }),
				};
			} catch (error) {
				if (error instanceof RuntimeToolExecutionError) {
					throw new AgentToolExecutionError(error.message, error.details, { cause: error });
				}
				throw error;
			}
		},
	};
}

function bindRuntimeValidationInput(
	toolName: string,
	validateArguments: (toolCall: ToolCall) => unknown,
): (input: Record<string, unknown>) => Record<string, unknown> {
	return (input) =>
		validateArguments({
			type: "toolCall",
			id: "runtime-validation",
			name: toolName,
			arguments: input,
		}) as Record<string, unknown>;
}

function toModelTool(tool: AgentRuntimeToolDefinition): Tool {
	return { name: tool.name, description: tool.description, parameters: tool.inputSchema };
}

function resolveLimits(limits: AgentCoreTurnEngineOptions["limits"]): AgentTurnRequest["limits"] {
	const maxModelCalls = limits?.maxModelCalls;
	const maxToolCalls = limits?.maxToolCalls;
	return {
		...(maxModelCalls === undefined ? {} : { maxModelCalls }),
		...(maxToolCalls === undefined ? {} : { maxToolCalls }),
		maxRecoveryAttempts: maxModelCalls ?? DEFAULT_MAX_RECOVERY_ATTEMPTS,
		checkpointTimeoutMs: limits?.contextCheckpointTimeoutMs ?? DEFAULT_CHECKPOINT_TIMEOUT_MS,
	};
}

function runFailure(result: AgentRunResult): Error {
	const failure = result.failure;
	const assistantError = result.lastAssistantMessage?.stopReason === "error" ? result.lastAssistantMessage : undefined;
	return new TurnExecutionError({
		code: failure?.code ?? (assistantError ? "PROVIDER_ERROR" : KERNEL_ERROR_CODES.TURN_FAILED),
		message:
			failure?.message ??
			(assistantError?.errorMessage?.trim() ||
				(assistantError
					? "Provider returned an assistant error response"
					: `Agent run ended with status: ${result.status}`)),
		retryable: failure?.retryable ?? assistantError?.failure?.retryable ?? false,
		origin: failure?.origin ?? (assistantError ? "provider" : "runtime"),
		...(failure?.details && Object.keys(failure.details).length > 0 ? { details: failure.details } : {}),
	});
}

function runtimeFailureFromAI(details: AIErrorDetails): RuntimeFailure {
	return runtimeFailureFromAIErrorDetails(details);
}

function lifecycle(phase: "agent_start" | "turn_start" | "turn_end" | "agent_end"): RuntimeSessionObservationEvent {
	return { type: "lifecycle", phase, source: "runtime-core" };
}

function messageLifecycle(message: RuntimeMessageEnvelope): TurnEngineEvent[] {
	return [
		{ type: "execution_observation", observation: { type: "message.start", message } },
		{ type: "execution_observation", observation: { type: "message.end", message } },
	];
}

function contextRecordToUserMessage(record: SessionContextRecord): Message {
	return { role: "user", content: record.content, timestamp: record.timestamp ?? Date.now() };
}

function toRuntimeMessages(
	messages: readonly Message[],
	identities: WeakMap<object, RuntimeMessageEnvelope>,
): Message[] {
	return messages.flatMap((message) => {
		const identity = identities.get(message);
		if (identity) return envelopeToRuntimeMessages(identity);
		return [message];
	});
}

function toRuntimeMessageEnvelopes(
	messages: readonly Message[],
	identities: WeakMap<object, RuntimeMessageEnvelope>,
): RuntimeMessageEnvelope[] {
	return messages.map((message) => identities.get(message) ?? { kind: "message", message });
}

function toRuntimeMessageEnvelope(
	message: Message,
	identities: WeakMap<object, RuntimeMessageEnvelope>,
): RuntimeMessageEnvelope {
	return identities.get(message) ?? { kind: "message", message };
}

function hydrateMessages(
	envelopes: readonly RuntimeMessageEnvelope[],
	identities: WeakMap<object, RuntimeMessageEnvelope>,
): Message[] {
	return envelopes.map((envelope) => {
		const message = envelopeToPlaceholder(envelope);
		if (envelope.kind !== "message" || envelope.origin || envelope.messageId) identities.set(message, envelope);
		return message;
	});
}

function messageIdentity(
	message: Message,
	identities: WeakMap<object, RuntimeMessageEnvelope>,
): Pick<Extract<TurnEngineEvent, { readonly type: "message" }>, "messageId" | "origin"> {
	const envelope = identities.get(message);
	if (envelope?.kind !== "message") return {};
	return {
		...(envelope.messageId ? { messageId: envelope.messageId } : {}),
		...(envelope.origin ? { origin: envelope.origin } : {}),
	};
}

function isContinuationMessage(
	value: ContinuationMessage["message"] | ContinuationMessage,
): value is ContinuationMessage {
	return "message" in value && "source" in value;
}

function envelopeToPlaceholder(envelope: RuntimeMessageEnvelope): Message {
	if (envelope.kind === "message") return envelope.message;
	if (envelope.kind === "opaque" && envelope.modelMessage) return envelope.modelMessage;
	if (envelope.kind === "context") return contextRecordToUserMessage(envelope.record);
	return { role: "user", content: [], timestamp: envelope.timestamp };
}

function envelopeToRuntimeMessages(envelope: RuntimeMessageEnvelope): Message[] {
	if (envelope.kind === "message") return [envelope.message];
	if (envelope.kind === "opaque") return envelope.modelMessage ? [envelope.modelMessage] : [];
	if (!envelope.record.modelVisible) return [];
	return [
		{
			role: "user",
			content: envelope.record.content,
			timestamp: envelope.timestamp,
		},
	];
}
