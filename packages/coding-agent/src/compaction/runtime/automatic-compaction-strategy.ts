import { type Message, providerAuthenticationError } from "@vetta/ai";
import { runtimeFailureFromError } from "@vetta/runtime-core";
import type {
	ConsecutiveFailureCircuitBreaker,
	ContextPreparationInput,
	PreparedContext,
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
	type CompactionSettings,
	createInConversationSummaryRequest,
	estimateContextTokens,
	estimateTokens,
	getCompactThreshold,
	prepareCompaction,
	shouldCompact,
	shouldPrefire,
} from "../index.js";
import type { CompactionPrefireCache } from "./compaction-prefire-cache.js";
import type { CodingAgentCompactionRecordFactoryOptions } from "./compaction-record-factory.js";
import { createCodingAgentCompactionRecord } from "./compaction-record-factory.js";
import {
	assemblePreparedMessages,
	isOverflowFromCurrentModel,
	projectCompactedHistory,
	removeAssistantMessage,
	toActiveCompactionSessionEntries,
} from "./conversation-compaction-projection.js";
import { hasImageRetryPlaceholder } from "./image-request-failure-recovery.js";
import { projectPinnedConversationDocument } from "./pinned-conversation-projection.js";
import { applyPinnedModelContext } from "./pinned-model-context-projection.js";

export interface CodingAgentAutomaticCompactionStrategyOptions {
	readonly resolveApiKey: CodingAgentContextRuntimeOptions["resolveApiKey"];
	readonly hookRuntime: CodingAgentContextRuntimeOptions["hookRuntime"];
	readonly memoryRollover: CodingAgentContextRuntimeOptions["memoryRollover"];
	readonly generateCompaction: NonNullable<CodingAgentContextRuntimeOptions["generateCompaction"]>;
	readonly failureRecovery: CodingAgentModelCallFailureRecovery;
	readonly circuitBreaker: ConsecutiveFailureCircuitBreaker;
	readonly prefire: CompactionPrefireCache;
	readonly recordFactory: CodingAgentCompactionRecordFactoryOptions;
	readonly recordEstimatedTokens: (tokens: number) => void;
	readonly timeoutMs?: number;
}

/**
 * Runtime Core fails the whole Turn when a context checkpoint runs past five minutes. Automatic
 * compaction gives up a minute earlier so the Turn continues and the commit still fits.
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
				},
				signal,
			);
			if (recovery) {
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
		if (!overflow && !shouldCompact(estimate.tokens, contextWindow, settings)) {
			if (shouldPrefire(estimate.tokens, contextWindow, settings)) {
				const generationContext = await this.generationContext(
					input,
					callMessages,
					assembledTokens,
					contextWindow,
					settings,
					signal,
				);
				this.options.prefire.start(entries, settings, model, input.modelBinding?.credential, generationContext);
			}
			return unchanged(callMessages, assembledTokens);
		}
		const compactionReason = overflow ? "overflow" : "threshold";
		const preparation = prepareCompaction(entries, settings);
		const skipReason = this.skipReason(preparation);
		// Crossing the threshold again is checked on every model call; a skip there is not news worth
		// a failure line each time. Overflow still reports it because the model call cannot proceed.
		if (skipReason && compactionReason === "threshold") return unchanged(callMessages, assembledTokens);
		await input.reportObservation({
			type: "compaction.start",
			reason: compactionReason,
			contextTokens: estimate.tokens,
			contextWindow,
			thresholdTokens: getCompactThreshold(contextWindow, settings),
			source: "agent",
		});
		if (skipReason || !preparation) {
			await input.reportObservation({
				type: "compaction.end",
				success: false,
				reason: compactionReason,
				errorMessage: skipReason,
				source: "agent",
			});
			return unchanged(callMessages, assembledTokens);
		}

		const timeoutMs = this.options.timeoutMs ?? DEFAULT_AUTOMATIC_COMPACTION_TIMEOUT_MS;
		const deadline = new AbortController();
		const timer = setTimeout(
			() =>
				deadline.abort(
					new Error(`Compaction did not finish within ${formatDuration(timeoutMs)}; continuing without it`),
				),
			timeoutMs,
		);
		const attemptSignal = AbortSignal.any([signal, deadline.signal]);
		try {
			const apiKey = input.modelBinding?.credential
				? await input.modelBinding.credential.resolve()
				: await this.options.resolveApiKey(model);
			if (!apiKey) {
				await input.reportObservation({
					type: "compaction.end",
					success: false,
					reason: compactionReason,
					errorMessage: `No API key for ${model.provider}`,
					failure: runtimeFailureFromError(
						providerAuthenticationError(model, `No credentials configured for ${model.provider}/${model.id}`),
					),
					source: "agent",
				});
				return unchanged(callMessages, assembledTokens);
			}
			const preHookOutcome = await untilAborted(
				this.options.hookRuntime.runPreCompact("auto", attemptSignal),
				attemptSignal,
			);
			if (preHookOutcome.shouldStop || preHookOutcome.shouldBlock) {
				await input.reportObservation({
					type: "compaction.end",
					success: false,
					reason: compactionReason,
					errorMessage:
						preHookOutcome.stopReason ?? preHookOutcome.blockReason ?? "Compaction blocked by ecosystem hook",
					source: "agent",
				});
				return unchanged(callMessages, assembledTokens);
			}
			await untilAborted(
				this.options.memoryRollover?.beforeCompaction({ preparation, model, apiKey, signal: attemptSignal }),
				attemptSignal,
			);

			const extensionResult = await untilAborted(
				extensionRuntime?.beforeCompaction({ preparation, branchEntries: entries, signal: attemptSignal }),
				attemptSignal,
			);
			if (extensionResult?.cancel) {
				await input.reportObservation({
					type: "compaction.end",
					success: false,
					reason: compactionReason,
					errorMessage: "Compaction cancelled by extension",
					source: "agent",
				});
				return unchanged(callMessages, assembledTokens);
			}
			const prefired = extensionResult?.compaction ? undefined : this.options.prefire.take(entries);
			const generationContext =
				overflow || prefired || extensionResult?.compaction
					? { reasoning: input.modelBinding?.reasoning }
					: await this.generationContext(
							input,
							callMessages,
							assembledTokens,
							contextWindow,
							settings,
							attemptSignal,
						);
			const result =
				extensionResult?.compaction ??
				prefired ??
				(await untilAborted(
					this.options.generateCompaction(preparation, model, apiKey, undefined, attemptSignal, generationContext),
					attemptSignal,
				));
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
			this.options.circuitBreaker.recordFailure();
			await input.reportObservation({
				type: "compaction.end",
				success: false,
				reason: compactionReason,
				errorMessage: error instanceof Error ? error.message : String(error),
				failure: runtimeFailureFromError(error, { origin: "provider", code: "COMPACTION_FAILED" }),
				source: "agent",
			});
			return unchanged(callMessages, assembledTokens);
		} finally {
			clearTimeout(timer);
		}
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

/** Settles with the signal's reason as soon as it aborts, even when the work ignores the signal. */
function untilAborted<T>(work: Promise<T> | T, signal: AbortSignal): Promise<T> {
	if (signal.aborted) return Promise.reject(signal.reason);
	return new Promise<T>((resolve, reject) => {
		const onAbort = () => reject(signal.reason);
		signal.addEventListener("abort", onAbort, { once: true });
		Promise.resolve(work)
			.then(resolve, reject)
			.finally(() => signal.removeEventListener("abort", onAbort));
	});
}

function formatDuration(ms: number): string {
	return ms % 1000 === 0 ? `${ms / 1000}s` : `${ms}ms`;
}

function unchanged(messages: PreparedContext["messages"], estimatedTokens: number): PreparedContext {
	return { messages, estimatedTokens };
}
