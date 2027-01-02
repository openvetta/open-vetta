import { type Api, type Message, type Model, providerAuthenticationError } from "@vetta/ai";
import { runtimeFailureFromError } from "@vetta/runtime-core";
import type {
	ConsecutiveFailureCircuitBreaker,
	ContextPreparationInput,
	PreparedContext,
	RuntimeSessionObservationEvent,
} from "@vetta/runtime-core/kernel";
import type {
	CodingAgentCompactionExtensionRuntime,
	CodingAgentContextRuntimeOptions,
	CodingAgentModelCallFailureRecovery,
	CodingAgentPinnedModelContext,
} from "../../runtime-contracts/index.js";
import {
	type CompactionGenerationContext,
	type CompactionPreparation,
	type CompactionResult,
	type CompactionSettings,
	createInConversationSummaryRequest,
	estimateContextTokens,
	estimateTokens,
	getCompactionPressure,
	getCompactThreshold,
	prepareCompaction,
} from "../index.js";
import type { BackgroundCompaction } from "./background-compaction.js";
import { runCompactionHook, untilAborted } from "./compaction-hook-limit.js";
import type { CodingAgentCompactionRecordFactoryOptions } from "./compaction-record-factory.js";
import { createCodingAgentCompactionRecord } from "./compaction-record-factory.js";
import {
	assemblePreparedMessages,
	isOverflowFromCurrentModel,
	projectCompactedHistory,
	removeAssistantMessage,
	toActiveCompactionSessionEntries,
} from "./conversation-compaction-projection.js";
import { isContextManagedExternally } from "./external-context-management.js";
import { hasImageRetryPlaceholder } from "./image-request-failure-recovery.js";
import { projectPinnedConversationDocument } from "./pinned-conversation-projection.js";
import { applyPinnedModelContext } from "./pinned-model-context-projection.js";

export interface CodingAgentAutomaticCompactionStrategyOptions {
	readonly resolveApiKey: CodingAgentContextRuntimeOptions["resolveApiKey"];
	readonly resolveModelForCall: CodingAgentContextRuntimeOptions["resolveModelForCall"];
	readonly hookRuntime: CodingAgentContextRuntimeOptions["hookRuntime"];
	readonly memoryRollover: CodingAgentContextRuntimeOptions["memoryRollover"];
	readonly generateCompaction: NonNullable<CodingAgentContextRuntimeOptions["generateCompaction"]>;
	readonly failureRecovery: CodingAgentModelCallFailureRecovery;
	readonly circuitBreaker: ConsecutiveFailureCircuitBreaker;
	readonly background: BackgroundCompaction;
	readonly recordFactory: CodingAgentCompactionRecordFactoryOptions;
	readonly recordEstimatedTokens: (tokens: number) => void;
	readonly timeoutMs?: number;
}

/**
 * Runtime Core fails the whole Turn when a context checkpoint runs past five minutes. A model call
 * stops waiting for the background summary a minute earlier so the Turn continues and the commit fits.
 */
const DEFAULT_AUTOMATIC_COMPACTION_TIMEOUT_MS = 240_000;

/** Coding-specific automatic compaction policy used behind Runtime Core's ContextStrategy contract. */
export class CodingAgentAutomaticCompactionStrategy {
	constructor(private readonly options: CodingAgentAutomaticCompactionStrategyOptions) {}

	async prepare(
		input: ContextPreparationInput,
		signal: AbortSignal,
		baseSettings: CompactionSettings,
		extensionRuntime: CodingAgentCompactionExtensionRuntime | undefined,
		pinnedContext?: CodingAgentPinnedModelContext,
	): Promise<PreparedContext> {
		signal.throwIfAborted();
		const reason = input.reason ?? "turn_start";
		const model = input.modelBinding?.model;
		const contextWindow = model?.contextWindow ?? input.tokenBudget;
		const settings =
			this.options.memoryRollover?.adjustCompactionSettings(baseSettings, contextWindow) ?? baseSettings;
		if (reason === "assistant_error" && input.triggeringAssistantMessage) {
			const recovery = await this.options.failureRecovery.recover(
				{
					messages: input.messages,
					assistantMessage: input.triggeringAssistantMessage,
					recoveryAttempt: input.recoveryAttempt ?? 0,
					...(model ? { model } : {}),
				},
				signal,
			);
			if (recovery) {
				if (recovery.notice) {
					await input.reportObservation({ type: "session.notice", source: "agent", ...recovery.notice });
				}
				const recoveredTokens = estimateContextTokens(recovery.messages).tokens;
				this.options.recordEstimatedTokens(recoveredTokens);
				return { messages: recovery.messages, estimatedTokens: recoveredTokens, retry: true };
			}
		}
		const canRecoverOverflow =
			(input.recoveryAttempt ?? 0) === 0 ||
			((input.recoveryAttempt ?? 0) === 1 && hasImageRetryPlaceholder(input.messages));
		const overflow =
			(reason === "assistant_error" || reason === "assistant_result") &&
			canRecoverOverflow &&
			model !== undefined &&
			isOverflowFromCurrentModel(input.triggeringAssistantMessage, model, contextWindow);
		const callMessages = overflow
			? removeAssistantMessage(input.messages, input.triggeringAssistantMessage)
			: [...input.messages];
		const measuredMessages = reason === "turn_start" ? [...input.historyMessages] : callMessages;
		const estimate = estimateContextTokens(measuredMessages);
		const assembledTokens = estimateContextTokens(callMessages).tokens;
		this.options.recordEstimatedTokens(assembledTokens);
		if (reason === "turn_start") return unchanged(callMessages, assembledTokens);
		if (!model || !input.document || contextWindow <= 0 || !settings.enabled) {
			return unchanged(callMessages, assembledTokens);
		}

		const entries = toActiveCompactionSessionEntries(
			projectPinnedConversationDocument(input.compactionSourceDocument ?? input.document, pinnedContext),
		);

		if (reason === "assistant_error" && !overflow) return unchanged(callMessages, assembledTokens);
		// Overflow still compacts: the session must survive when the external manager fails.
		if (!overflow && isContextManagedExternally(this.options.resolveModelForCall?.(model) ?? model)) {
			return unchanged(callMessages, assembledTokens);
		}
		const pressure = overflow ? "overflow" : getCompactionPressure(estimate.tokens, contextWindow, settings);
		if (pressure === "below") return unchanged(callMessages, assembledTokens);
		const compactionReason = overflow ? "overflow" : "threshold";
		const report = (observation: CompactionEndObservation) =>
			input.reportObservation({ type: "compaction.end", reason: compactionReason, source: "agent", ...observation });
		const reportStart = () =>
			input.reportObservation({
				type: "compaction.start",
				reason: compactionReason,
				contextTokens: estimate.tokens,
				contextWindow,
				thresholdTokens: getCompactThreshold(contextWindow, settings),
				source: "agent",
			});

		let job = this.options.background.current(entries);
		if (job?.state.status === "failed") {
			// A summary that failed in the background is news once the context needs it.
			const error = job.state.error;
			this.options.background.discard(job);
			job = undefined;
			if (pressure !== "prefire") {
				await reportStart();
				await report({ success: false, errorMessage: errorMessage(error), failure: compactionFailure(error) });
				return unchanged(callMessages, assembledTokens);
			}
		}
		if (!job) {
			const preparation = withBackground(prepareCompaction(entries, settings), input.backgroundMessages);
			const skipReason = this.skipReason(preparation);
			if (skipReason || !preparation) {
				// Crossing the threshold again is checked on every model call; a skip there is not news
				// worth a failure line each time. Overflow still reports it because the call cannot proceed.
				if (overflow) {
					await reportStart();
					await report({ success: false, errorMessage: skipReason });
				}
				return unchanged(callMessages, assembledTokens);
			}
			const generationContext = overflow
				? { reasoning: input.modelBinding?.reasoning }
				: await this.generationContext(input, callMessages, assembledTokens, contextWindow, settings, signal);
			const credential = input.modelBinding?.credential;
			job = this.options.background.start(entries, preparation, (jobSignal) =>
				this.generate(preparation, model, credential, generationContext, jobSignal),
			);
			if (!job) return unchanged(callMessages, assembledTokens);
		}
		if (pressure === "prefire") return unchanged(callMessages, assembledTokens);
		const mustWait = pressure === "overflow" || (pressure === "hard-limit" && !job.waitedAtHardLimit);
		if (job.state.status === "running" && !mustWait) return unchanged(callMessages, assembledTokens);

		await reportStart();
		const timeoutMs = this.options.timeoutMs ?? DEFAULT_AUTOMATIC_COMPACTION_TIMEOUT_MS;
		const deadline = new AbortController();
		const timer = setTimeout(() => deadline.abort(new CompactionWaitTimeout(timeoutMs)), timeoutMs);
		const attemptSignal = AbortSignal.any([signal, deadline.signal]);
		try {
			if (job.state.status === "running") await untilAborted(job.settled, attemptSignal);
			if (job.state.status === "failed") {
				// The job already counted against the circuit breaker when it failed.
				this.options.background.discard(job);
				await report({
					success: false,
					errorMessage: errorMessage(job.state.error),
					failure: compactionFailure(job.state.error),
				});
				return unchanged(callMessages, assembledTokens);
			}
			const preHookOutcome = await runCompactionHook(
				(hookSignal) => this.options.hookRuntime.runPreCompact("auto", hookSignal),
				attemptSignal,
			);
			if (preHookOutcome?.shouldStop || preHookOutcome?.shouldBlock) {
				await report({
					success: false,
					errorMessage:
						preHookOutcome.stopReason ?? preHookOutcome.blockReason ?? "Compaction blocked by ecosystem hook",
				});
				return unchanged(callMessages, assembledTokens);
			}
			const extensionResult = await untilAborted(
				extensionRuntime?.beforeCompaction({
					preparation: job.preparation,
					branchEntries: entries,
					signal: attemptSignal,
				}),
				attemptSignal,
			);
			if (extensionResult?.cancel) {
				await report({ success: false, errorMessage: "Compaction cancelled by extension" });
				return unchanged(callMessages, assembledTokens);
			}
			const result = extensionResult?.compaction ?? this.options.background.take(job);
			if (!result) throw new Error("Background compaction was superseded before it could be applied");
			attemptSignal.throwIfAborted();
			const record = createCodingAgentCompactionRecord(
				result,
				compactionReason,
				extensionResult?.compaction !== undefined,
				this.options.recordFactory,
			);
			const compactedHistory = projectCompactedHistory(
				input.document,
				input.sessionId,
				input.turnId,
				record,
				pinnedContext,
			);
			const messages = applyPinnedModelContext(
				assemblePreparedMessages(
					compactedHistory,
					input,
					reason,
					compactionReason,
					input.triggeringAssistantMessage,
				),
				pinnedContext,
			);
			const compactedEstimate = estimateContextTokens(messages).tokens;
			this.options.recordEstimatedTokens(compactedEstimate);
			return { messages, estimatedTokens: compactedEstimate, compaction: record };
		} catch (error) {
			const waitedTooLong = deadline.signal.aborted && !signal.aborted;
			if (waitedTooLong && job.state.status === "running") {
				// The summary keeps generating; later calls adopt it without stopping again.
				this.options.background.markWaitedAtHardLimit(job);
			} else if (!signal.aborted) {
				this.options.circuitBreaker.recordFailure();
			}
			await report({ success: false, errorMessage: errorMessage(error), failure: compactionFailure(error) });
			return unchanged(callMessages, assembledTokens);
		} finally {
			clearTimeout(timer);
		}
	}

	/** Generates the summary of one history prefix, off the model call that started it. */
	private async generate(
		preparation: CompactionPreparation,
		model: Model<Api>,
		credential: { resolve(): Promise<string | undefined> | string | undefined } | undefined,
		generationContext: CompactionGenerationContext,
		signal: AbortSignal,
	): Promise<CompactionResult> {
		const apiKey = credential ? await credential.resolve() : await this.options.resolveApiKey(model);
		if (!apiKey) {
			throw providerAuthenticationError(model, `No credentials configured for ${model.provider}/${model.id}`);
		}
		await this.options.memoryRollover?.beforeCompaction({ preparation, model, apiKey, signal });
		signal.throwIfAborted();
		return await this.options.generateCompaction(preparation, model, apiKey, undefined, signal, generationContext);
	}

	/**
	 * Prepares the summary as a follow-up of this very model call when the conversation still fits
	 * with the summary request and its answer, so the provider serves the history from its cache.
	 */
	private async generationContext(
		input: ContextPreparationInput,
		callMessages: readonly Message[],
		callTokens: number,
		contextWindow: number,
		settings: CompactionSettings,
		signal: AbortSignal,
	): Promise<CompactionGenerationContext> {
		const reasoning = input.modelBinding?.reasoning;
		const request = createInConversationSummaryRequest();
		const requestTokens = callTokens + estimateTokens(request) + Math.floor(0.8 * settings.reserveTokens);
		if (!input.prepareSideRequest || requestTokens > contextWindow) return { reasoning };
		try {
			const sideRequest = await input.prepareSideRequest([...callMessages, request], signal);
			return { reasoning, sideRequest };
		} catch (error) {
			if (signal.aborted) throw error;
			return { reasoning };
		}
	}

	private skipReason(preparation: CompactionPreparation | undefined): string | undefined {
		if (!this.options.circuitBreaker.canAttempt())
			return "Compaction circuit breaker is open after repeated failures";
		if (
			!preparation ||
			(preparation.messagesToSummarize.length === 0 && preparation.turnPrefixMessages.length === 0)
		) {
			return "No eligible history prefix remained after applying the compaction keep-tail policy";
		}
		return undefined;
	}
}

/** The summary replaces the background too, so its generator must see it ahead of the history. */
function withBackground(
	preparation: CompactionPreparation | undefined,
	background: readonly Message[] | undefined,
): CompactionPreparation | undefined {
	if (!preparation || !background?.length) return preparation;
	return { ...preparation, messagesToSummarize: [...background, ...preparation.messagesToSummarize] };
}

type CompactionEndObservation = Omit<
	Extract<RuntimeSessionObservationEvent, { readonly type: "compaction.end" }>,
	"type" | "reason" | "source"
>;

/** Waiting for the background summary ran out of the checkpoint's budget. */
class CompactionWaitTimeout extends Error {
	constructor(timeoutMs: number) {
		super(`Compaction did not finish within ${formatDuration(timeoutMs)}; it keeps running and applies once ready`);
		this.name = "CompactionWaitTimeout";
	}
}

function compactionFailure(error: unknown) {
	return runtimeFailureFromError(error, { origin: "provider", code: "COMPACTION_FAILED" });
}

function errorMessage(error: unknown): string {
	return error instanceof Error ? error.message : String(error);
}

function formatDuration(ms: number): string {
	return ms % 1000 === 0 ? `${ms / 1000}s` : `${ms}ms`;
}

function unchanged(messages: PreparedContext["messages"], estimatedTokens: number): PreparedContext {
	return { messages, estimatedTokens };
}
