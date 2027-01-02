import {
	AI_ERROR_CODES,
	type Api,
	type AssistantMessage,
	isAIError,
	type Message,
	type Model,
	type UserMessage,
} from "@vetta/ai";
import type { HookDispatchOutcome } from "@vetta/ecosystem-adapter/hooks";
import {
	applyStoredEventToConversationDocument,
	type ConversationDocument,
	createEmptyConversationDocument,
} from "@vetta/runtime-core/conversation";
import type {
	ContextPreparationInput,
	ModelCallSideRequest,
	RuntimeSessionObservationEvent,
	StoredSessionEvent,
} from "@vetta/runtime-core/kernel";
import { describe, expect, it, vi } from "vitest";
import type { CompactionPreparation, CompactionResult, CompactionSettings } from "../../src/compaction/index.js";
import { toActiveCompactionSessionEntries } from "../../src/compaction/runtime/conversation-compaction-projection.js";
import {
	DefaultCodingAgentContextRuntime as CodingAgentContextRuntime,
	type CodingAgentContextRuntimeOptions,
} from "../../src/compaction/runtime/index.js";
import { COMPACTION_SUMMARY_PREFIX, COMPACTION_SUMMARY_SUFFIX } from "../../src/model-context/index.js";
import type {
	CodingAgentCompactionExtensionRuntime,
	CodingAgentPinnedModelContext,
} from "../../src/runtime-contracts/index.js";

describe("DefaultCodingAgentContextRuntime", () => {
	it("rebuilds the active compaction source from the latest summary, its kept tail, and later growth", () => {
		let document = documentFromMessages([
			userMessage("discarded", 1),
			userMessage("kept", 2),
			assistantMessage("kept response", 20, 3),
		]);
		document = applyStoredEventToConversationDocument(
			document,
			{
				type: "context.compacted",
				sessionId: "session-1",
				turnId: "turn-1",
				record: {
					summary: "previous summary",
					summaryMessage: userMessage("previous summary", 4),
					firstKeptEntryId: "event-2",
					tokensBefore: 20,
					reason: "threshold",
				},
				timestamp: 4,
			},
			4,
		);
		document = applyStoredEventToConversationDocument(
			document,
			{
				type: "message.appended",
				sessionId: "session-1",
				turnId: "turn-1",
				message: userMessage("new growth", 5),
				timestamp: 5,
			},
			5,
		);

		const entries = toActiveCompactionSessionEntries(document);

		expect(entries.map(({ id }) => id)).toEqual(["event-4", "event-2", "event-3", "event-5"]);
		expect(entries.map(({ type }) => type)).toEqual(["compaction", "message", "message", "message"]);
	});

	it("summarizes only supplied records with the admitted model settings and no compaction hooks", async () => {
		let settings = compactingSettings();
		const hooks = createHookRuntime();
		const generateCompaction = vi.fn(
			async (
				preparation: CompactionPreparation,
				_model: Model<Api>,
				_apiKey: string,
				customInstructions: string | undefined,
			) => ({
				summary: "shared public summary",
				firstKeptEntryId: preparation.firstKeptEntryId,
				tokensBefore: preparation.tokensBefore,
				details: { instructions: customInstructions },
			}),
		);
		const runtime = new CodingAgentContextRuntime({
			hookRuntime: hooks,
			resolveApiKey: () => "key",
			resolveSettings: () => settings,
			generateCompaction,
		});
		const signal = new AbortController().signal;
		const bound = await runtime.bindForTurn({
			sessionId: "leader-session",
			operationId: "shared-summary",
			reason: "context_summary",
			signal,
		});
		settings = { ...settings, keepRecentTokens: settings.keepRecentTokens + 1 };

		await expect(
			bound.summarizeContext(
				{
					sessionId: "leader-session",
					records: [
						{
							type: "team.public",
							content: "member-visible decision",
							modelVisible: true,
							metadata: { authorAgentId: "leader" },
							timestamp: 5,
						},
					],
					modelBinding: { model: MODEL },
					previousSummary: "older public summary",
					customInstructions: "preserve author attribution",
				},
				signal,
			),
		).resolves.toMatchObject({
			summary: "shared public summary",
			details: { instructions: "preserve author attribution" },
		});

		const preparation = generateCompaction.mock.calls[0]?.[0];
		expect(preparation).toMatchObject({
			firstKeptEntryId: "transient-context-summary-boundary",
			previousSummary: "older public summary",
			isSplitTurn: false,
			settings: compactingSettings(),
		});
		expect(preparation?.messagesToSummarize).toEqual([
			expect.objectContaining({
				role: "custom",
				customType: "team.public",
				content: "member-visible decision",
				details: { authorAgentId: "leader" },
			}),
		]);
		expect(hooks.runPreCompact).not.toHaveBeenCalled();
		expect(hooks.runPostCompact).not.toHaveBeenCalled();
		await bound.releaseTurnBinding?.();
	});

	it("rejects non-model-visible records before resolving summary credentials", async () => {
		const resolveApiKey = vi.fn(() => "key");
		const runtime = new CodingAgentContextRuntime({
			hookRuntime: createHookRuntime(),
			resolveApiKey,
		});
		await expect(
			runtime.summarizeContext(
				{
					sessionId: "session-1",
					records: [{ type: "private", content: "secret", modelVisible: false }],
					modelBinding: { model: MODEL },
				},
				new AbortController().signal,
			),
		).rejects.toThrow("non-model-visible");
		expect(resolveApiKey).not.toHaveBeenCalled();
	});

	it("captures all context contributors synchronously before awaiting pinned materialization", async () => {
		let resolvePinned!: (value: CodingAgentPinnedModelContext) => void;
		const pending = new Promise<CodingAgentPinnedModelContext>((resolve) => {
			resolvePinned = resolve;
		});
		let version = 1;
		const captures: number[] = [];
		const runtime = new CodingAgentContextRuntime({
			hookRuntime: createHookRuntime(),
			resolveApiKey: () => "key",
			bindPinnedModelContext: () => pending,
			extensionRuntime: createExtensionRuntime({
				bindForTurn: () => {
					captures.push(version);
					return createExtensionRuntime({});
				},
			}),
			bindTransformAgentContext: () => {
				const capturedVersion = version;
				captures.push(version);
				return {
					transform: async (messages) => [...messages, userMessage(`transform-${capturedVersion}`, 2)],
					release() {},
				};
			},
		});
		const signal = new AbortController().signal;
		const binding = runtime.bindForTurn({ sessionId: "session-1", operationId: "turn", reason: "turn", signal });
		version = 2;
		resolvePinned({
			id: "shared",
			records: [{ type: "public", content: "shared", timestamp: 1, modelVisible: true }],
		});
		const bound = await binding;
		try {
			expect(captures).toEqual([1, 1]);
			expect(
				(
					await bound.transform(
						{ sessionId: "session-1", turnId: "turn", messages: [], modelBinding: { model: MODEL } },
						signal,
					)
				).map(messageText),
			).toEqual(["shared", "transform-1"]);
		} finally {
			await bound.releaseTurnBinding?.();
		}
	});

	it.each(["invalid", "cancelled"] as const)(
		"releases captures when asynchronous pinned materialization is %s",
		async (failure) => {
			let resolvePinned!: (value: CodingAgentPinnedModelContext) => void;
			const pending = new Promise<CodingAgentPinnedModelContext>((resolve) => {
				resolvePinned = resolve;
			});
			const extensionRelease = vi.fn();
			const transformRelease = vi.fn();
			const runtime = new CodingAgentContextRuntime({
				hookRuntime: createHookRuntime(),
				resolveApiKey: () => "key",
				bindPinnedModelContext: () => pending,
				extensionRuntime: createExtensionRuntime({
					bindForTurn: async () => createExtensionRuntime({ releaseTurnBinding: extensionRelease }),
				}),
				bindTransformAgentContext: () => ({ transform: async (messages) => messages, release: transformRelease }),
			});
			const controller = new AbortController();
			const binding = runtime.bindForTurn({
				sessionId: "session-1",
				operationId: "manual",
				reason: "manual_compaction",
				signal: controller.signal,
			});
			if (failure === "cancelled") controller.abort();
			resolvePinned({ id: failure === "invalid" ? "" : "valid", records: [] });
			await expect(binding).rejects.toThrow();
			expect(extensionRelease).toHaveBeenCalledOnce();
			expect(transformRelease).toHaveBeenCalledOnce();
		},
	);

	it("keeps manual compaction context, settings and extension hooks isolated from later bindings", async () => {
		let omittedEntry = "event-1";
		let settings = compactingSettings();
		const before = vi.fn(async () => undefined);
		const after = vi.fn(async () => undefined);
		const release = vi.fn();
		const generateCompaction = vi.fn(async (preparation: CompactionPreparation) => ({
			summary: "private summary",
			firstKeptEntryId: preparation.firstKeptEntryId,
			tokensBefore: preparation.tokensBefore,
		}));
		const runtime = new CodingAgentContextRuntime({
			hookRuntime: createHookRuntime(),
			resolveApiKey: () => "key",
			resolveSettings: () => settings,
			generateCompaction,
			bindPinnedModelContext: () => ({
				id: omittedEntry,
				records: [],
				conversationProjections: [{ entryId: omittedEntry, kind: "omit-entry" }],
			}),
			extensionRuntime: createExtensionRuntime({
				beforeCompaction: async () => {
					throw new Error("Unbound extension");
				},
				bindForTurn: () =>
					createExtensionRuntime({
						beforeCompaction: before,
						afterCompaction: after,
						releaseTurnBinding: release,
					}),
			}),
		});
		const signal = new AbortController().signal;
		const admission = {
			sessionId: "session-1",
			operationId: "manual-1",
			reason: "manual_compaction" as const,
			signal,
		};
		const first = await runtime.bindForTurn(admission);
		omittedEntry = "event-2";
		settings = { ...settings, keepRecentTokens: 100_000 };
		const second = await runtime.bindForTurn({ ...admission, operationId: "preview", reason: "preview" });
		const document = documentFromMessages([
			userMessage("PUBLIC_IMPORT", 1),
			userMessage("PRIVATE_REQUEST".repeat(40), 2),
			assistantMessage("private answer", 90, 3),
			userMessage("current", 4),
		]);
		const input = { sessionId: "session-1", document, modelBinding: { model: MODEL } };
		try {
			const record = await first.compactManual(input, signal);
			const committed = applyStoredEventToConversationDocument(
				document,
				{
					type: "context.compacted",
					sessionId: "session-1",
					record,
					timestamp: 42,
				},
				document.journalVersion + 1,
			);
			await first.onManualCompactionCommitted?.(record, input, signal, committed);
			expect(generateCompaction).toHaveBeenCalledOnce();
			expect(JSON.stringify(generateCompaction.mock.calls[0])).not.toContain("PUBLIC_IMPORT");
			expect(JSON.stringify(generateCompaction.mock.calls[0])).toContain("PRIVATE_REQUEST");
			expect(before).toHaveBeenCalledOnce();
			expect(after).toHaveBeenCalledOnce();
			expect(document.entries).toHaveLength(4);
		} finally {
			await first.releaseTurnBinding?.();
			await second.releaseTurnBinding?.();
		}
		expect(release).toHaveBeenCalledTimes(2);
	});

	it.each(["automatic", "manual"] as const)(
		"preserves private execution blocks of a published answer during %s compaction",
		async (mode) => {
			const published: AssistantMessage = {
				...assistantMessage("PUBLIC_ANSWER", 90, 2),
				content: [
					{ type: "thinking", thinking: "PRIVATE_REASONING", thinkingSignature: "signature" },
					{ type: "toolCall", id: "tool-1", name: "read", arguments: { path: "file" } },
					{ type: "text", text: "PUBLIC_ANSWER" },
				],
			};
			const history: Message[] = [
				userMessage("private request".repeat(40), 1),
				published,
				{
					role: "toolResult",
					toolCallId: "tool-1",
					toolName: "read",
					content: [{ type: "text", text: "PRIVATE_TOOL_RESULT" }],
					isError: false,
					timestamp: 3,
				},
				userMessage("current", 4),
			];
			const document = documentFromMessages(history);
			const generateCompaction = vi.fn(async (preparation: CompactionPreparation) => ({
				summary: "private summary",
				firstKeptEntryId: preparation.firstKeptEntryId,
				tokensBefore: preparation.tokensBefore,
			}));
			const runtime = new CodingAgentContextRuntime({
				hookRuntime: createHookRuntime(),
				resolveApiKey: () => "key",
				resolveSettings: compactingSettings,
				generateCompaction,
				bindPinnedModelContext: () => ({
					id: "generation",
					records: [{ type: "public", content: "PUBLIC_ANSWER", timestamp: 2, modelVisible: true }],
					conversationProjections: [{ entryId: "event-2", kind: "omit-assistant-text" }],
				}),
			});
			const signal = new AbortController().signal;
			const bound = await runtime.bindForTurn({
				sessionId: "session-1",
				operationId: "turn-1",
				reason: "turn",
				signal,
			});
			try {
				if (mode === "automatic")
					await bound.prepare(
						{ ...preparationInput(document, history, history, []), reason: "model_call" },
						signal,
					);
				else
					await bound.compactManual({ sessionId: "session-1", document, modelBinding: { model: MODEL } }, signal);
				const preparation = JSON.stringify(generateCompaction.mock.calls[0]);
				expect(preparation).not.toContain("PUBLIC_ANSWER");
				expect(preparation).toContain("PRIVATE_REASONING");
				expect(preparation).toContain("signature");
				expect(preparation).toContain("PRIVATE_TOOL_RESULT");
				expect(preparation).toContain('"type":"toolCall"');
				expect(document.entries.find((entry) => entry.id === "event-2")).toMatchObject({ message: published });
			} finally {
				await bound.releaseTurnBinding?.();
			}
		},
	);

	it("snapshots nested pinned content for the whole Turn and refreshes it on the next Turn", async () => {
		const content = [{ type: "text" as const, text: "shared-v1" }];
		const bind = vi.fn(() => ({
			id: "shared",
			records: [{ type: "public", content, timestamp: 1, modelVisible: true }],
		}));
		const runtime = new CodingAgentContextRuntime({
			hookRuntime: createHookRuntime(),
			resolveApiKey: () => "key",
			bindPinnedModelContext: bind,
		});
		const admission = {
			sessionId: "session-1",
			operationId: "turn-1",
			reason: "turn" as const,
			signal: new AbortController().signal,
		};
		const first = await runtime.bindForTurn(admission);
		content[0]!.text = "shared-v2";
		const input = {
			sessionId: "session-1",
			turnId: "turn-1",
			messages: [userMessage("current", 2)],
			modelBinding: { model: MODEL },
		};
		expect((await first.transform(input, admission.signal)).map(messageText)).toEqual(["shared-v1", "current"]);
		expect((await first.transform(input, admission.signal)).map(messageText)).toEqual(["shared-v1", "current"]);
		expect(bind).toHaveBeenCalledOnce();
		await first.releaseTurnBinding?.();
		const second = await runtime.bindForTurn({ ...admission, operationId: "turn-2" });
		expect((await second.transform(input, admission.signal)).map(messageText)).toEqual(["shared-v2", "current"]);
		await second.releaseTurnBinding?.();
	});

	it.each(["automatic", "manual"] as const)("keeps pinned public history out of %s compaction", async (mode) => {
		const history = [
			userMessage("PUBLIC_IMPORT", 1),
			userMessage("private request".repeat(40), 2),
			assistantMessage("private response", 90, 3),
			userMessage("current", 4),
		];
		const document = documentFromMessages(history);
		const generateCompaction = vi.fn(async (preparation: CompactionPreparation) => ({
			summary: "private summary",
			firstKeptEntryId: preparation.firstKeptEntryId,
			tokensBefore: preparation.tokensBefore,
		}));
		const runtime = new CodingAgentContextRuntime({
			hookRuntime: createHookRuntime(),
			resolveApiKey: () => "key",
			resolveSettings: compactingSettings,
			generateCompaction,
			bindPinnedModelContext: () => ({
				id: "shared-generation",
				records: [{ type: "public", content: "PUBLIC_IMPORT", timestamp: 1, modelVisible: true }],
				conversationProjections: [{ entryId: "event-1", kind: "omit-entry" }],
			}),
		});
		const signal = new AbortController().signal;
		const bound = await runtime.bindForTurn({
			sessionId: "session-1",
			operationId: "turn-1",
			reason: "turn",
			signal,
		});
		if (mode === "automatic") {
			const prepared = await bound.prepare(
				{ ...preparationInput(document, history, history, []), reason: "model_call" },
				signal,
			);
			expect(prepared.compaction).toBeDefined();
			expect(prepared.messages.map(messageText).filter((text) => text === "PUBLIC_IMPORT")).toEqual([
				"PUBLIC_IMPORT",
			]);
			expect(messageText(prepared.messages[0]!)).toBe("PUBLIC_IMPORT");
		} else {
			await bound.compactManual({ sessionId: "session-1", document, modelBinding: { model: MODEL } }, signal);
		}
		expect(generateCompaction).toHaveBeenCalledOnce();
		expect(JSON.stringify(generateCompaction.mock.calls[0])).not.toContain("PUBLIC_IMPORT");
		expect(JSON.stringify(generateCompaction.mock.calls[0])).toContain("private request");
		expect(document.entries[0]?.id).toBe("event-1");
		await bound.releaseTurnBinding?.();
	});

	it("rejects invalid pinned context before acquiring extension resources", async () => {
		const bindExtension = vi.fn();
		const runtime = new CodingAgentContextRuntime({
			hookRuntime: createHookRuntime(),
			resolveApiKey: () => "key",
			bindPinnedModelContext: () => ({
				id: "invalid",
				records: [{ type: "hidden", content: "secret", timestamp: 1, modelVisible: false }],
			}),
			extensionRuntime: createExtensionRuntime({ bindForTurn: bindExtension }),
		});
		await expect(
			runtime.bindForTurn({
				sessionId: "session-1",
				operationId: "turn",
				reason: "turn",
				signal: new AbortController().signal,
			}),
		).rejects.toThrow("invalid record");
		expect(bindExtension).not.toHaveBeenCalled();
	});

	it("releases an acquired extension binding if the following transform binding fails", async () => {
		const release = vi.fn();
		const runtime = new CodingAgentContextRuntime({
			hookRuntime: createHookRuntime(),
			resolveApiKey: () => "key",
			extensionRuntime: createExtensionRuntime({
				bindForTurn: () => createExtensionRuntime({ releaseTurnBinding: release }),
			}),
			bindTransformAgentContext: () => {
				throw new Error("transform binding failed");
			},
		});
		await expect(
			runtime.bindForTurn({
				sessionId: "session-1",
				operationId: "turn",
				reason: "turn",
				signal: new AbortController().signal,
			}),
		).rejects.toThrow("transform binding failed");
		expect(release).toHaveBeenCalledOnce();
	});

	it("releases every binding once even when a cleanup throws synchronously", async () => {
		const releaseTransform = vi.fn();
		const releaseExtension = vi.fn(() => {
			throw new Error("cleanup failed");
		});
		const runtime = new CodingAgentContextRuntime({
			hookRuntime: createHookRuntime(),
			resolveApiKey: () => "key",
			extensionRuntime: createExtensionRuntime({ releaseTurnBinding: releaseExtension }),
			bindTransformAgentContext: () => ({ transform: async (messages) => messages, release: releaseTransform }),
		});
		const bound = await runtime.bindForTurn({
			sessionId: "session-1",
			operationId: "turn",
			reason: "turn",
			signal: new AbortController().signal,
		});
		await expect(bound.releaseTurnBinding?.()).rejects.toThrow("Failed to release");
		await bound.releaseTurnBinding?.();
		expect(releaseTransform).toHaveBeenCalledOnce();
		expect(releaseExtension).toHaveBeenCalledOnce();
	});

	it("freezes time-based projection decisions for every model call in a Turn", async () => {
		let now = 100_000;
		const runtime = new CodingAgentContextRuntime({
			hookRuntime: createHookRuntime(),
			resolveApiKey: () => "key",
			now: () => now,
		});
		const bound = await runtime.bindForTurn({
			sessionId: "session-1",
			operationId: "turn-1",
			reason: "turn",
			signal: new AbortController().signal,
		});
		const messages = [
			...Array.from({ length: 9 }, (_, index) => thinkingAssistantMessage(`thought-${index}`, 80_000 + index)),
			userMessage("current", 90_000),
		];
		const input = {
			sessionId: "session-1",
			turnId: "turn-1",
			messages,
			modelBinding: { model: { ...MODEL, contextWindow: 10_000, maxTokens: 100 } },
		};

		const first = await bound.transform(input, new AbortController().signal);
		now = 200_000;
		const second = await bound.transform(input, new AbortController().signal);

		expect(first).toEqual(second);
		expect(first[0]?.content).toEqual([{ type: "thinking", thinking: "thought-0" }]);
		await bound.releaseTurnBinding?.();
	});

	it("keeps admitted compaction settings for every model call in the Turn", async () => {
		let enabled = true;
		const generateCompaction = vi.fn(async (preparation: CompactionPreparation) => ({
			summary: "summary",
			firstKeptEntryId: preparation.firstKeptEntryId,
			tokensBefore: preparation.tokensBefore,
		}));
		const runtime = new CodingAgentContextRuntime({
			hookRuntime: createHookRuntime(),
			resolveApiKey: () => "key",
			resolveSettings: () => ({ ...compactingSettings(), enabled }),
			generateCompaction,
		});
		const bound = await runtime.bindForTurn({
			sessionId: "session-1",
			operationId: "turn-1",
			reason: "turn",
			signal: new AbortController().signal,
		});
		enabled = false;
		const history = [
			userMessage("old request".repeat(40), 1),
			assistantMessage("old response", 90, 2),
			userMessage("kept request", 3),
		] satisfies Message[];
		const input = {
			...preparationInput(documentFromMessages(history), history, history, []),
			reason: "model_call" as const,
		};

		const admitted = await bound.prepare(input, new AbortController().signal);
		const nextTurn = await runtime.prepare(input, new AbortController().signal);

		expect(admitted.compaction).toBeDefined();
		expect(nextTurn.compaction).toBeUndefined();
		expect(generateCompaction).toHaveBeenCalledOnce();
		await bound.releaseTurnBinding?.();
	});

	it("skips a threshold compaction silently when the keep-tail policy would retain every message", async () => {
		const history = [
			userMessage("old request", 1),
			assistantMessage("old response", 90, 2),
			userMessage("current input", 3),
		] satisfies Message[];
		const observations: RuntimeSessionObservationEvent[] = [];
		const generateCompaction = vi.fn(async (): Promise<CompactionResult> => {
			throw new Error("must not run");
		});
		const hooks = createHookRuntime();
		const runtime = new CodingAgentContextRuntime({
			hookRuntime: hooks,
			resolveApiKey: () => "key",
			resolveSettings: () => ({ ...compactingSettings(), keepRecentTokens: 50_000 }),
			generateCompaction,
		});
		const input: ContextPreparationInput = {
			...preparationInput(documentFromMessages(history), history, history, observations),
			reason: "model_call",
		};

		const prepared = await runtime.prepare(input, new AbortController().signal);
		await runtime.prepare(input, new AbortController().signal);

		expect(prepared.compaction).toBeUndefined();
		expect(prepared.messages.map(messageText)).toEqual(history.map(messageText));
		expect(generateCompaction).not.toHaveBeenCalled();
		expect(hooks.runPreCompact).not.toHaveBeenCalled();
		expect(observations).toEqual([]);
	});

	it("reports an overflow compaction that has no eligible history prefix", async () => {
		const overflow = overflowAssistantMessage(3);
		const messages = [
			userMessage("old request", 1),
			assistantMessage("old response", 90, 2),
			overflow,
		] satisfies Message[];
		const observations: RuntimeSessionObservationEvent[] = [];
		const summaries = summaryModel(async () => {
			throw new Error("must not run");
		});
		const runtime = new CodingAgentContextRuntime({
			hookRuntime: createHookRuntime(),
			resolveApiKey: () => "key",
			resolveSettings: () => ({ ...compactingSettings(), keepRecentTokens: 50_000 }),
			generateCompaction: summaries.generateCompaction,
		});

		const prepared = await runtime.prepare(
			{
				...preparationInput(documentFromMessages(messages), messages, messages, observations),
				reason: "assistant_error",
				triggeringAssistantMessage: overflow,
				recoveryAttempt: 0,
			},
			new AbortController().signal,
		);

		expect(prepared.compaction).toBeUndefined();
		expect(summaries.requests).toEqual([]);
		expect(observations).toMatchObject([
			{ type: "compaction.start", reason: "overflow" },
			{
				type: "compaction.end",
				success: false,
				reason: "overflow",
				errorMessage: "No eligible history prefix remained after applying the compaction keep-tail policy",
			},
		]);
	});

	it("asks the summary to reason at the conversation's level", async () => {
		const history = [
			userMessage("old request".repeat(40), 1),
			assistantMessage("old response", 90, 2),
			userMessage("current input", 3),
		] satisfies Message[];
		const summaries = summaryModel(async (preparation) => summaryOf(preparation));
		const runtime = new CodingAgentContextRuntime({
			hookRuntime: createHookRuntime(),
			resolveApiKey: () => "key",
			resolveSettings: compactingSettings,
			generateCompaction: summaries.generateCompaction,
		});
		const input: ContextPreparationInput = {
			...preparationInput(documentFromMessages(history), history, history, []),
			modelBinding: { model: MODEL, reasoning: "low" },
			reason: "model_call",
		};

		await runtime.prepare(input, new AbortController().signal);

		expect(summaries.requests).toEqual([
			{
				model: MODEL,
				apiKey: "key",
				customInstructions: undefined,
				signal: expect.any(AbortSignal),
				context: { reasoning: "low" },
			},
		]);
	});

	it("summarizes on the triggering model call while the conversation still fits with the request", async () => {
		const model = { ...MODEL, contextWindow: 100_000 };
		const history = [
			userMessage("old request".repeat(40), 1),
			assistantMessage("old response", 50_100, 2),
			userMessage("current input", 3),
		] satisfies Message[];
		const sideRequest: ModelCallSideRequest = {
			context: { messages: [] },
			stream: async () => {
				throw new Error("not sent by this strategy");
			},
		};
		const sideRequestsPrepared: { readonly messages: readonly unknown[]; readonly signal: AbortSignal }[] = [];
		const prepareSideRequest: NonNullable<ContextPreparationInput["prepareSideRequest"]> = async (
			messages,
			signal,
		) => {
			sideRequestsPrepared.push({ messages, signal });
			return sideRequest;
		};
		const summaries = summaryModel(async (preparation) => summaryOf(preparation));
		const runtime = new CodingAgentContextRuntime({
			hookRuntime: createHookRuntime(),
			resolveApiKey: () => "key",
			resolveSettings: () => ({ enabled: true, reserveTokens: 50_000, minFreePercent: 90, keepRecentTokens: 1 }),
			generateCompaction: summaries.generateCompaction,
		});

		await runtime.prepare(
			{
				...preparationInput(documentFromMessages(history), history, history, []),
				modelBinding: { model },
				reason: "model_call",
				prepareSideRequest,
			},
			new AbortController().signal,
		);

		await vi.waitFor(() => expect(summaries.requests).toHaveLength(1));
		expect(sideRequestsPrepared).toEqual([
			{
				messages: [
					...history,
					expect.objectContaining({
						role: "user",
						content: [{ type: "text", text: expect.stringContaining("CONTEXT COMPACTION REQUEST") }],
					}),
				],
				signal: expect.any(AbortSignal),
			},
		]);
		expect(summaries.requests).toEqual([
			{
				model,
				apiKey: "key",
				customInstructions: undefined,
				signal: expect.any(AbortSignal),
				context: expect.objectContaining({ sideRequest }),
			},
		]);
	});

	it("applies a background summary at the threshold without ever waiting for it", async () => {
		const history = [
			userMessage("old request".repeat(40), 1),
			assistantMessage("old response", 82, 2),
			userMessage("current input", 3),
		] satisfies Message[];
		const observations: RuntimeSessionObservationEvent[] = [];
		const summary = deferred<void>();
		const summaries = summaryModel(async (preparation) => {
			await summary.promise;
			return summaryOf(preparation);
		});
		const runtime = new CodingAgentContextRuntime({
			hookRuntime: createHookRuntime(),
			resolveApiKey: () => "key",
			resolveSettings: compactingSettings,
			generateCompaction: summaries.generateCompaction,
		});
		const input: ContextPreparationInput = {
			...preparationInput(documentFromMessages(history), history, history, observations),
			reason: "model_call",
		};

		const whileGenerating = await runtime.prepare(input, new AbortController().signal);
		await vi.waitFor(() => expect(summaries.requests).toHaveLength(1));
		const stillGenerating = await runtime.prepare(input, new AbortController().signal);
		summary.resolve();
		await vi.waitFor(async () =>
			expect((await runtime.prepare(input, new AbortController().signal)).compaction).toBeDefined(),
		);

		expect(whileGenerating.compaction).toBeUndefined();
		expect(stillGenerating.compaction).toBeUndefined();
		expect(summaries.requests).toHaveLength(1);
		expect(observations).toMatchObject([{ type: "compaction.start", reason: "threshold" }]);
	});

	it("leaves a model whose context is managed externally alone above the threshold", async () => {
		const history = [
			userMessage("old request".repeat(40), 1),
			assistantMessage("old response", 95, 2),
			userMessage("current input", 3),
		] satisfies Message[];
		const observations: RuntimeSessionObservationEvent[] = [];
		const summaries = summaryModel(async (preparation) => summaryOf(preparation));
		const runtime = new CodingAgentContextRuntime({
			hookRuntime: createHookRuntime(),
			resolveApiKey: () => "key",
			resolveSettings: compactingSettings,
			generateCompaction: summaries.generateCompaction,
		});
		const input: ContextPreparationInput = {
			...preparationInput(documentFromMessages(history), history, history, observations),
			reason: "model_call",
		};
		const managed = { ...input, modelBinding: { model: { ...MODEL, contextManagement: "external" as const } } };

		const prepared = await runtime.prepare(managed, new AbortController().signal);
		await new Promise((resolve) => setTimeout(resolve, 10));

		expect(prepared.messages).toEqual(history);
		expect(prepared.compaction).toBeUndefined();
		expect(summaries.requests).toHaveLength(0);
		expect(observations).toEqual([]);
		// The same conversation on a host-managed model does start a summary.
		await runtime.prepare(input, new AbortController().signal);
		await vi.waitFor(() => expect(summaries.requests).toHaveLength(1));
	});

	it("follows the endpoint each call is routed to: no compaction while a gateway manages context, compaction once it is gone", async () => {
		const history = [
			userMessage("old request".repeat(40), 1),
			assistantMessage("old response", 95, 2),
			userMessage("current input", 3),
		] satisfies Message[];
		const observations: RuntimeSessionObservationEvent[] = [];
		const summaries = summaryModel(async (preparation) => summaryOf(preparation));
		let routed = true;
		const runtime = new CodingAgentContextRuntime({
			hookRuntime: createHookRuntime(),
			resolveApiKey: () => "key",
			resolveSettings: compactingSettings,
			generateCompaction: summaries.generateCompaction,
			resolveModelForCall: (model) => (routed ? { ...model, contextManagement: "external" } : model),
		});
		const input: ContextPreparationInput = {
			...preparationInput(documentFromMessages(history), history, history, observations),
			reason: "model_call",
		};

		const whileRouted = await runtime.prepare(input, new AbortController().signal);
		await new Promise((resolve) => setTimeout(resolve, 10));

		expect(whileRouted.compaction).toBeUndefined();
		expect(summaries.requests).toHaveLength(0);
		routed = false;
		await runtime.prepare(input, new AbortController().signal);
		await vi.waitFor(() => expect(summaries.requests).toHaveLength(1));
	});

	it("still compacts a model whose context is managed externally when the model reports overflow", async () => {
		const overflow = overflowAssistantMessage(4);
		const messages = [
			userMessage("old request".repeat(40), 1),
			assistantMessage("old response", 90, 2),
			userMessage("kept request", 3),
			overflow,
		] satisfies Message[];
		const summaries = summaryModel(async (preparation) => summaryOf(preparation));
		const runtime = new CodingAgentContextRuntime({
			hookRuntime: createHookRuntime(),
			resolveApiKey: () => "key",
			resolveSettings: compactingSettings,
			generateCompaction: summaries.generateCompaction,
			now: () => 42,
		});
		const baseInput = preparationInput(documentFromMessages(messages), messages, messages, []);

		const prepared = await runtime.prepare(
			{
				...baseInput,
				modelBinding: { model: { ...MODEL, contextManagement: "external" as const } },
				reason: "assistant_error",
				triggeringAssistantMessage: overflow,
				recoveryAttempt: 0,
			},
			new AbortController().signal,
		);

		expect(summaries.requests).toHaveLength(1);
		expect(prepared.compaction?.reason).toBe("overflow");
	});

	it("stops waiting for a slow summary at the hard limit once, without cancelling it", async () => {
		const history = [
			userMessage("old request".repeat(40), 1),
			assistantMessage("old response", 90, 2),
			userMessage("current input", 3),
		] satisfies Message[];
		const observations: RuntimeSessionObservationEvent[] = [];
		const summary = deferred<void>();
		const summaries = summaryModel(async (preparation) => {
			await summary.promise;
			return summaryOf(preparation);
		});
		const runtime = new CodingAgentContextRuntime({
			hookRuntime: createHookRuntime(),
			resolveApiKey: () => "key",
			resolveSettings: compactingSettings,
			generateCompaction: summaries.generateCompaction,
			automaticCompactionTimeoutMs: 10,
		});
		const input: ContextPreparationInput = {
			...preparationInput(documentFromMessages(history), history, history, observations),
			reason: "model_call",
		};

		const timedOut = await runtime.prepare(input, new AbortController().signal);
		const afterTimeout = await runtime.prepare(input, new AbortController().signal);
		const observedBeforeSummary = observations.length;
		summary.resolve();
		await vi.waitFor(async () =>
			expect((await runtime.prepare(input, new AbortController().signal)).compaction).toBeDefined(),
		);

		expect(timedOut.compaction).toBeUndefined();
		expect(timedOut.messages.map(messageText)).toEqual(history.map(messageText));
		expect(afterTimeout.compaction).toBeUndefined();
		expect(summaries.requests).toHaveLength(1);
		expect(summaries.requests[0]?.signal.aborted).toBe(false);
		expect(observedBeforeSummary).toBe(2);
		expect(observations).toMatchObject([
			{ type: "compaction.start", reason: "threshold" },
			{
				type: "compaction.end",
				success: false,
				reason: "threshold",
				errorMessage: "Compaction did not finish within 10ms; it keeps running and applies once ready",
			},
			{ type: "compaction.start", reason: "threshold" },
		]);
	});

	it("reports a summary that failed in the background once the threshold is crossed", async () => {
		const history = [
			userMessage("old request".repeat(40), 1),
			assistantMessage("old response", 72, 2),
			userMessage("current input", 3),
		] satisfies Message[];
		const crossed = [...history.slice(0, 1), assistantMessage("old response", 82, 2), history[2]] satisfies Message[];
		const observations: RuntimeSessionObservationEvent[] = [];
		const summaries = summaryModel(async () => {
			throw new Error("provider unavailable");
		});
		const runtime = new CodingAgentContextRuntime({
			hookRuntime: createHookRuntime(),
			resolveApiKey: () => "key",
			resolveSettings: compactingSettings,
			generateCompaction: summaries.generateCompaction,
		});

		await runtime.prepare(
			{ ...preparationInput(documentFromMessages(history), history, history, observations), reason: "model_call" },
			new AbortController().signal,
		);
		await vi.waitFor(() => expect(summaries.requests).toHaveLength(1));
		const silentWhileBelowThreshold = observations.length;
		await runtime.prepare(
			{ ...preparationInput(documentFromMessages(crossed), crossed, crossed, observations), reason: "model_call" },
			new AbortController().signal,
		);

		expect(silentWhileBelowThreshold).toBe(0);
		expect(observations).toMatchObject([
			{ type: "compaction.start", reason: "threshold" },
			{ type: "compaction.end", success: false, errorMessage: "provider unavailable" },
		]);
	});

	it("stops starting summaries after repeated failures", async () => {
		const history = [
			userMessage("old request".repeat(40), 1),
			assistantMessage("old response", 90, 2),
			userMessage("current input", 3),
		] satisfies Message[];
		const observations: RuntimeSessionObservationEvent[] = [];
		const summaries = summaryModel(async () => {
			throw new Error("provider unavailable");
		});
		const runtime = new CodingAgentContextRuntime({
			hookRuntime: createHookRuntime(),
			resolveApiKey: () => "key",
			resolveSettings: compactingSettings,
			generateCompaction: summaries.generateCompaction,
		});
		const input: ContextPreparationInput = {
			...preparationInput(documentFromMessages(history), history, history, observations),
			reason: "model_call",
		};

		for (let attempt = 0; attempt < 3; attempt += 1) {
			await runtime.prepare(input, new AbortController().signal);
		}
		const afterFailures = observations.length;
		await runtime.prepare(input, new AbortController().signal);

		expect(summaries.requests).toHaveLength(3);
		expect(observations.at(-1)).toMatchObject({
			type: "compaction.end",
			success: false,
			errorMessage: "provider unavailable",
		});
		expect(observations).toHaveLength(afterFailures);
	});

	it("persists a threshold compaction while keeping transient turn input outside the summary", async () => {
		const history = [
			userMessage("old request".repeat(40), 1),
			assistantMessage("old response", 90, 2),
			userMessage("kept request", 3),
		] satisfies Message[];
		const currentInput = userMessage("current input", 4);
		const observations: RuntimeSessionObservationEvent[] = [];
		const hooks = createHookRuntime();
		const generateCompaction = vi.fn(
			async (preparation: CompactionPreparation): Promise<CompactionResult> => ({
				summary: "summary",
				firstKeptEntryId: preparation.firstKeptEntryId,
				tokensBefore: preparation.tokensBefore,
				details: { source: "test" },
			}),
		);
		const runtime = new CodingAgentContextRuntime({
			hookRuntime: hooks,
			resolveApiKey: () => "key",
			resolveSettings: compactingSettings,
			generateCompaction,
			now: () => 42,
		});
		const input: ContextPreparationInput = {
			...preparationInput(
				documentFromMessages([...history, currentInput]),
				[...history, currentInput],
				[...history, currentInput],
				observations,
			),
			reason: "model_call",
		};

		const prepared = await runtime.prepare(input, new AbortController().signal);

		expect(generateCompaction).toHaveBeenCalledOnce();
		expect(prepared.compaction).toEqual({
			summary: "summary",
			summaryMessage: {
				role: "user",
				content: [
					{
						type: "text",
						text: `${COMPACTION_SUMMARY_PREFIX}summary${COMPACTION_SUMMARY_SUFFIX}`,
					},
				],
				timestamp: 42,
			},
			firstKeptEntryId: "event-4",
			tokensBefore: 97,
			details: { source: "test" },
			reason: "threshold",
		});
		expect(prepared.messages.map(messageText)).toEqual([
			`${COMPACTION_SUMMARY_PREFIX}summary${COMPACTION_SUMMARY_SUFFIX}`,
			"current input",
		]);
		expect(hooks.runPreCompact).toHaveBeenCalledWith("auto", expect.any(AbortSignal));
		expect(hooks.runPostCompact).not.toHaveBeenCalled();
		expect(observations).toMatchObject([
			{
				type: "compaction.start",
				reason: "threshold",
				contextWindow: 100,
				thresholdTokens: 80,
				source: "agent",
			},
		]);

		const commitResult = await runtime.onCompactionCommitted(
			prepared.compaction!,
			input,
			new AbortController().signal,
		);

		expect(commitResult).toEqual({ continueExecution: true });
		expect(hooks.runPostCompact).toHaveBeenCalledWith("auto", expect.any(AbortSignal));
		expect(hooks.markSessionStart).toHaveBeenCalledWith("compact");
		expect(observations).toMatchObject([{ type: "compaction.start", reason: "threshold", source: "agent" }]);
	});

	it("persists recoverable work state in both the compaction record and model-visible summary", async () => {
		const history = [
			userMessage("old request".repeat(40), 1),
			assistantMessage("old response", 90, 2),
			userMessage("kept request", 3),
		] satisfies Message[];
		const runtime = new CodingAgentContextRuntime({
			hookRuntime: createHookRuntime(),
			resolveApiKey: () => "key",
			resolveSettings: compactingSettings,
			generateCompaction: async (preparation) => ({
				summary: "summary",
				firstKeptEntryId: preparation.firstKeptEntryId,
				tokensBefore: preparation.tokensBefore,
			}),
			readCompactionWorkState: () => ({
				todos: [{ id: 1, content: "run checks", status: "in_progress" }],
				backgroundTasks: [
					{
						id: "task-1",
						command: "bunx vitest --run",
						status: "running",
						outputFile: "C:/tmp/task-1.log",
					},
				],
			}),
			now: () => 42,
		});

		const record = await runtime.compactManual(
			{
				sessionId: "session-1",
				document: documentFromMessages(history),
				modelBinding: { model: MODEL },
			},
			new AbortController().signal,
		);

		expect(record.summary).toContain("<runtime-work-state>");
		expect(record.summary).toContain('"nextTodoId":1');
		expect(record.summary).toContain('"id":"task-1"');
		expect(messageText(record.summaryMessage)).toBe(
			`${COMPACTION_SUMMARY_PREFIX}${record.summary}${COMPACTION_SUMMARY_SUFFIX}`,
		);
	});

	it("does not persist a compaction when the pre-compact hook blocks", async () => {
		const history = [
			userMessage("old request".repeat(40), 1),
			assistantMessage("old response", 90, 2),
			userMessage("kept request", 3),
		] satisfies Message[];
		const observations: RuntimeSessionObservationEvent[] = [];
		const generateCompaction = vi.fn(
			async (preparation: CompactionPreparation): Promise<CompactionResult> => ({
				summary: "summary",
				firstKeptEntryId: preparation.firstKeptEntryId,
				tokensBefore: preparation.tokensBefore,
			}),
		);
		const hooks = createHookRuntime({
			...emptyHookOutcome(),
			shouldBlock: true,
			blockReason: "blocked by test",
		});
		const runtime = new CodingAgentContextRuntime({
			hookRuntime: hooks,
			resolveApiKey: () => "key",
			resolveSettings: compactingSettings,
			generateCompaction,
		});
		const input: ContextPreparationInput = {
			...preparationInput(documentFromMessages(history), history, history, observations),
			reason: "model_call",
		};

		const prepared = await runtime.prepare(input, new AbortController().signal);

		expect(prepared.messages).toEqual(history);
		expect(prepared.compaction).toBeUndefined();
		expect(observations).toMatchObject([
			{ type: "compaction.start", reason: "threshold", contextWindow: 100, thresholdTokens: 80, source: "agent" },
			{
				type: "compaction.end",
				success: false,
				reason: "threshold",
				errorMessage: "blocked by test",
				source: "agent",
			},
		]);
	});

	it("compacts at a same-turn model-call checkpoint and preserves transient provider context", async () => {
		const persistentMessages = [
			userMessage("old request".repeat(40), 1),
			assistantMessage("old response", 90, 2),
			userMessage("kept request", 3),
			toolResultMessage(1),
		] satisfies Message[];
		const providerMessage = userMessage("provider context", 10);
		const runtime = new CodingAgentContextRuntime({
			hookRuntime: createHookRuntime(),
			resolveApiKey: () => "key",
			resolveSettings: () => ({ ...compactingSettings(), keepRecentTokens: 5 }),
			generateCompaction: async (preparation) => ({
				summary: "summary",
				firstKeptEntryId: preparation.firstKeptEntryId,
				tokensBefore: preparation.tokensBefore,
			}),
			now: () => 42,
		});
		const observations: RuntimeSessionObservationEvent[] = [];
		const input: ContextPreparationInput = {
			...preparationInput(
				documentFromMessages(persistentMessages),
				persistentMessages,
				[persistentMessages[0], persistentMessages[1], providerMessage, ...persistentMessages.slice(2)],
				observations,
			),
			reason: "model_call",
			transientMessages: [providerMessage],
		};

		const prepared = await runtime.prepare(input, new AbortController().signal);

		expect(prepared.compaction?.reason).toBe("threshold");
		expect(prepared.messages.map(messageText)).toEqual([
			`${COMPACTION_SUMMARY_PREFIX}summary${COMPACTION_SUMMARY_SUFFIX}`,
			"provider context",
			"kept request",
			"result-1",
		]);
		expect(observations).toMatchObject([{ type: "compaction.start", reason: "threshold", source: "agent" }]);
	});

	it.each([
		["finished turns", [userMessage("own request".repeat(40), 3), assistantMessage("own reply", 90, 4)]],
		["a single running turn", [userMessage("own request", 3), assistantMessage("own reply", 90, 4)]],
		["nothing but the current request", [userMessage("own request", 3)]],
	] satisfies [string, Message[]][])("folds inherited background into the summary with %s", async (_name, history) => {
		const background = [
			userMessage("parent request".repeat(40), 1),
			assistantMessage("parent reply", 90, 2),
		] satisfies Message[];
		const transient = userMessage("provider context", 10);
		const summarized: unknown[] = [];
		const runtime = new CodingAgentContextRuntime({
			hookRuntime: createHookRuntime(),
			resolveApiKey: () => "key",
			resolveSettings: compactingSettings,
			generateCompaction: async (preparation) => {
				summarized.push(...preparation.messagesToSummarize);
				return summaryOf(preparation);
			},
			now: () => 42,
		});
		const input: ContextPreparationInput = {
			...preparationInput(documentFromMessages(history), history, [...background, ...history, transient], []),
			reason: "model_call",
			transientMessages: [transient],
			backgroundMessages: background,
		};

		const prepared = await runtime.prepare(input, new AbortController().signal);

		expect(summarized.slice(0, 2)).toEqual(background);
		expect(prepared.compaction?.reason).toBe("threshold");
		const texts = prepared.messages.map(messageText);
		expect(texts.slice(0, 2)).toEqual([
			`${COMPACTION_SUMMARY_PREFIX}summary${COMPACTION_SUMMARY_SUFFIX}`,
			"provider context",
		]);
		expect(texts.some((text) => text.startsWith("parent"))).toBe(false);
		expect(texts.length).toBeGreaterThan(2);
	});

	it("compacts and retries only the first matching-model overflow without retaining the error message", async () => {
		const overflow = overflowAssistantMessage(4);
		const messages = [
			userMessage("old request".repeat(40), 1),
			assistantMessage("old response", 90, 2),
			userMessage("kept request", 3),
			overflow,
		] satisfies Message[];
		const generateCompaction = vi.fn(
			async (preparation: CompactionPreparation): Promise<CompactionResult> => ({
				summary: "overflow summary",
				firstKeptEntryId: preparation.firstKeptEntryId,
				tokensBefore: preparation.tokensBefore,
			}),
		);
		const runtime = new CodingAgentContextRuntime({
			hookRuntime: createHookRuntime(),
			resolveApiKey: () => "key",
			resolveSettings: compactingSettings,
			generateCompaction,
			now: () => 42,
		});
		const observations: RuntimeSessionObservationEvent[] = [];
		const baseInput = preparationInput(documentFromMessages(messages), messages, messages, observations);

		const prepared = await runtime.prepare(
			{
				...baseInput,
				reason: "assistant_error",
				triggeringAssistantMessage: overflow,
				recoveryAttempt: 0,
			},
			new AbortController().signal,
		);
		const repeated = await runtime.prepare(
			{
				...baseInput,
				reason: "assistant_error",
				triggeringAssistantMessage: overflow,
				recoveryAttempt: 1,
			},
			new AbortController().signal,
		);

		expect(generateCompaction).toHaveBeenCalledOnce();
		expect(prepared.compaction?.reason).toBe("overflow");
		expect(prepared.messages.map(messageText)).not.toContain("prompt is too long");
		expect(repeated.compaction).toBeUndefined();
		expect(observations).toMatchObject([{ type: "compaction.start", reason: "overflow", source: "agent" }]);
	});

	it("retries an image-rejected request once without images before falling back to overflow compaction", async () => {
		const rejected = {
			...assistantMessage("rejected", 0, 4),
			stopReason: "error" as const,
			errorMessage: "413 status code (no body)",
		};
		const messages = [
			userMessage("old request".repeat(40), 1),
			assistantMessage("old response", 90, 2),
			userImageMessage("image-data", 3),
			rejected,
		] satisfies Message[];
		const generateCompaction = vi.fn(
			async (preparation: CompactionPreparation): Promise<CompactionResult> => ({
				summary: "image overflow summary",
				firstKeptEntryId: preparation.firstKeptEntryId,
				tokensBefore: preparation.tokensBefore,
			}),
		);
		const runtime = new CodingAgentContextRuntime({
			hookRuntime: createHookRuntime(),
			resolveApiKey: () => "key",
			resolveSettings: compactingSettings,
			generateCompaction,
		});
		const observations: RuntimeSessionObservationEvent[] = [];

		const imageRetry = await runtime.prepare(
			{
				...preparationInput(documentFromMessages(messages), messages, messages, observations),
				reason: "assistant_error",
				triggeringAssistantMessage: rejected,
				recoveryAttempt: 0,
			},
			new AbortController().signal,
		);
		const repeated = { ...rejected, timestamp: 5 };
		const repeatedMessages = [...imageRetry.messages, repeated];
		const compacted = await runtime.prepare(
			{
				...preparationInput(
					documentFromMessages(repeatedMessages),
					repeatedMessages,
					repeatedMessages,
					observations,
				),
				reason: "assistant_error",
				triggeringAssistantMessage: repeated,
				recoveryAttempt: 1,
			},
			new AbortController().signal,
		);

		expect(imageRetry.retry).toBe(true);
		expect(imageRetry.compaction).toBeUndefined();
		expect(imageRetry.messages).not.toContain(rejected);
		expect(messageText(imageRetry.messages.at(-1))).toContain("image omitted after the model rejected");
		expect(messageText(messages[2])).toBe("");
		expect(compacted.compaction?.reason).toBe("overflow");
		expect(generateCompaction).toHaveBeenCalledOnce();
	});

	it("treats a successful response whose input usage exceeds the context window as overflow", async () => {
		const silentOverflow = assistantMessage("truncated response", 101, 4);
		const messages = [
			userMessage("old request".repeat(40), 1),
			assistantMessage("old response", 90, 2),
			userMessage("kept request", 3),
			silentOverflow,
		] satisfies Message[];
		const runtime = new CodingAgentContextRuntime({
			hookRuntime: createHookRuntime(),
			resolveApiKey: () => "key",
			resolveSettings: compactingSettings,
			generateCompaction: async (preparation) => ({
				summary: "overflow summary",
				firstKeptEntryId: preparation.firstKeptEntryId,
				tokensBefore: preparation.tokensBefore,
			}),
		});
		const observations: RuntimeSessionObservationEvent[] = [];

		const prepared = await runtime.prepare(
			{
				...preparationInput(documentFromMessages(messages), messages, messages, observations),
				reason: "assistant_result",
				triggeringAssistantMessage: silentOverflow,
				recoveryAttempt: 0,
			},
			new AbortController().signal,
		);

		expect(prepared.compaction?.reason).toBe("overflow");
		expect(prepared.messages.map(messageText)).not.toContain("truncated response");
		expect(observations).toMatchObject([{ type: "compaction.start", reason: "overflow", source: "agent" }]);
	});

	it("runs manual compaction through extension override and committed callback without invoking the summarizer", async () => {
		const history = [
			userMessage("old request".repeat(40), 1),
			assistantMessage("old response", 90, 2),
			userMessage("kept request", 3),
		] satisfies Message[];
		const document = documentFromMessages(history);
		const hooks = createHookRuntime();
		const extensionRuntime: CodingAgentCompactionExtensionRuntime = {
			beforeCompaction: vi.fn(async (input) => {
				expect(input.customInstructions).toBe("preserve decisions");
				return {
					compaction: {
						summary: "extension summary",
						firstKeptEntryId: input.preparation.firstKeptEntryId,
						tokensBefore: input.preparation.tokensBefore,
						details: { source: "extension" },
					},
				};
			}),
			afterCompaction: vi.fn(async () => {}),
		};
		const generateCompaction = vi.fn(async (): Promise<CompactionResult> => {
			throw new Error("summarizer must not run");
		});
		const runtime = new CodingAgentContextRuntime({
			hookRuntime: hooks,
			resolveApiKey: () => "key",
			resolveSettings: compactingSettings,
			generateCompaction,
			extensionRuntime,
			now: () => 42,
		});

		const record = await runtime.compactManual(
			{
				sessionId: "session-1",
				document,
				modelBinding: { model: MODEL },
				customInstructions: "preserve decisions",
			},
			new AbortController().signal,
		);
		const committedDocument = applyStoredEventToConversationDocument(
			document,
			{
				type: "context.compacted",
				sessionId: "session-1",
				record,
				timestamp: 42,
			},
			document.journalVersion + 1,
		);
		await runtime.onManualCompactionCommitted(
			record,
			{ sessionId: "session-1", document, modelBinding: { model: MODEL } },
			new AbortController().signal,
			committedDocument,
		);

		expect(record).toMatchObject({
			summary: "extension summary",
			firstKeptEntryId: "event-3",
			tokensBefore: 93,
			details: { source: "extension" },
			fromHook: true,
			reason: "manual",
		});
		expect(generateCompaction).not.toHaveBeenCalled();
		expect(hooks.runPreCompact).toHaveBeenCalledWith("manual", expect.any(AbortSignal));
		expect(extensionRuntime.afterCompaction).toHaveBeenCalledWith({
			compactionEntry: expect.objectContaining({
				type: "compaction",
				summary: "extension summary",
				firstKeptEntryId: "event-3",
			}),
			fromExtension: true,
		});
		expect(hooks.runPostCompact).toHaveBeenCalledWith("manual", expect.any(AbortSignal));
		expect(hooks.markSessionStart).toHaveBeenCalledWith("compact");
		expect(runtime.readAutoCompactionEnabled()).toBe(true);
		runtime.setAutoCompactionEnabled(false);
		expect(runtime.readAutoCompactionEnabled()).toBe(false);
	});

	it("preserves extension cancellation semantics for manual compaction", async () => {
		const history = [
			userMessage("old request".repeat(40), 1),
			assistantMessage("old response", 90, 2),
			userMessage("kept request", 3),
		] satisfies Message[];
		const extensionRuntime: CodingAgentCompactionExtensionRuntime = {
			beforeCompaction: vi.fn(async () => ({ cancel: true })),
			afterCompaction: vi.fn(async () => {}),
		};
		const generateCompaction = vi.fn(async (): Promise<CompactionResult> => {
			throw new Error("summarizer must not run");
		});
		const hooks = createHookRuntime();
		const runtime = new CodingAgentContextRuntime({
			hookRuntime: hooks,
			resolveApiKey: () => "key",
			resolveSettings: compactingSettings,
			generateCompaction,
			extensionRuntime,
		});

		await expect(
			runtime.compactManual(
				{
					sessionId: "session-1",
					document: documentFromMessages(history),
					modelBinding: { model: MODEL },
				},
				new AbortController().signal,
			),
		).rejects.toThrow("Compaction cancelled");

		expect(extensionRuntime.beforeCompaction).toHaveBeenCalledOnce();
		expect(extensionRuntime.afterCompaction).not.toHaveBeenCalled();
		expect(generateCompaction).not.toHaveBeenCalled();
		expect(hooks.runPostCompact).not.toHaveBeenCalled();
		expect(hooks.markSessionStart).not.toHaveBeenCalled();
	});

	it("uses the shared AI authentication contract for manual compaction credential failures", async () => {
		const runtime = new CodingAgentContextRuntime({
			hookRuntime: createHookRuntime(),
			resolveApiKey: () => undefined,
		});
		const result = runtime.compactManual(
			{
				sessionId: "session-1",
				document: documentFromMessages([userMessage("old request".repeat(40), 1), userMessage("kept request", 2)]),
				modelBinding: { model: MODEL },
			},
			new AbortController().signal,
		);

		await expect(result).rejects.toMatchObject({
			code: AI_ERROR_CODES.AUTHENTICATION_FAILED,
			provider: MODEL.provider,
			modelId: MODEL.id,
			retryable: false,
		});
		try {
			await result;
			throw new Error("Expected compaction to reject");
		} catch (error) {
			expect(isAIError(error)).toBe(true);
		}
	});

	it("keeps low-pressure ToolResults on every model call without mutating persisted messages", async () => {
		const runtime = new CodingAgentContextRuntime({
			hookRuntime: createHookRuntime(),
			resolveApiKey: () => "key",
		});
		const messages = Array.from({ length: 9 }, (_, index) => toolResultMessage(index));
		const input = {
			sessionId: "session-1",
			turnId: "turn-1",
			messages,
			modelBinding: { model: MODEL },
		};

		const first = await runtime.transform(input, new AbortController().signal);
		const second = await runtime.transform(input, new AbortController().signal);

		expect(messageText(first[0])).toBe("result-0");
		expect(messageText(second[0])).toBe("result-0");
		expect(messageText(messages[0])).toBe("result-0");
		expect(first).not.toBe(second);
	});

	it("runs Extension context once with opaque identities and keeps model-invisible messages out of the call", async () => {
		const customMessage = {
			role: "custom" as const,
			customType: "visible-context",
			content: "visible",
			display: true,
			timestamp: 10,
		};
		const transformAgentContext = vi.fn(async (messages) => structuredClone(messages));
		const runtime = new CodingAgentContextRuntime({
			hookRuntime: createHookRuntime(),
			resolveApiKey: () => "key",
			transformAgentContext,
		});
		const input = {
			sessionId: "session-1",
			turnId: "turn-1",
			messages: [userMessage("visible", 10)],
			messageEnvelopes: [
				{
					kind: "opaque" as const,
					identity: customMessage,
					modelMessage: userMessage("visible", 10),
					timestamp: 10,
				},
				{
					kind: "context" as const,
					record: { type: "hidden-context", content: "hidden", modelVisible: false },
					timestamp: 11,
				},
			],
			modelBinding: { model: MODEL },
		};

		const transformed = await runtime.transform(input, new AbortController().signal);

		expect(transformAgentContext).toHaveBeenCalledOnce();
		expect(transformAgentContext.mock.calls[0][0]).toMatchObject([
			{ role: "custom", customType: "visible-context", content: "visible" },
			{ role: "custom", customType: "hidden-context", content: "hidden" },
		]);
		expect(transformed.map(messageText)).toEqual(["visible"]);
	});

	it("restores context usage from the document and then reports exact assistant usage", async () => {
		const runtime = new CodingAgentContextRuntime({
			hookRuntime: createHookRuntime(),
			resolveApiKey: () => "key",
		});
		runtime.initialize(documentFromMessages([userMessage("request", 1), assistantMessage("old", 125, 2)]));
		expect(runtime.readUsage(1_000)).toEqual({ tokens: 125, contextWindow: 1_000, percent: 12.5 });

		const message = assistantMessage("response", 250, 1);
		const event: StoredSessionEvent = {
			type: "message.appended",
			sessionId: "session-1",
			turnId: "turn-1",
			message,
			timestamp: 1,
		};

		await runtime.observe(event, new AbortController().signal);

		expect(runtime.readUsage(1_000)).toEqual({ tokens: 250, contextWindow: 1_000, percent: 25 });
	});

	it("reports the compacted context as soon as a compaction lands in the document", () => {
		const runtime = new CodingAgentContextRuntime({
			hookRuntime: createHookRuntime(),
			resolveApiKey: () => "key",
		});
		let document = documentFromMessages([
			userMessage("discarded ".repeat(400), 1),
			userMessage("kept", 2),
			assistantMessage("kept response", 6_000, 3),
		]);
		runtime.initialize(document);
		expect(runtime.readUsage(8_000).tokens).toBe(6_000);

		document = applyStoredEventToConversationDocument(
			document,
			{
				type: "context.compacted",
				sessionId: "session-1",
				turnId: "manual-compaction",
				record: {
					summary: "short summary",
					summaryMessage: userMessage(`${COMPACTION_SUMMARY_PREFIX}short summary${COMPACTION_SUMMARY_SUFFIX}`, 4),
					firstKeptEntryId: "event-2",
					tokensBefore: 6_000,
					reason: "manual",
				},
				timestamp: 4,
			},
			4,
		);
		runtime.onDocumentChanged(document);

		expect(runtime.readUsage(8_000).tokens).toBeLessThan(200);
	});
});

function preparationInput(
	document: ConversationDocument,
	historyMessages: readonly Message[],
	messages: readonly Message[],
	observations: RuntimeSessionObservationEvent[],
): ContextPreparationInput {
	return {
		sessionId: "session-1",
		turnId: "turn-1",
		historyMessages,
		messages,
		tokenBudget: MODEL.contextWindow,
		reservedOutputTokens: MODEL.maxTokens ?? 0,
		modelBinding: { model: MODEL },
		document,
		reportObservation: async (observation) => {
			observations.push(observation);
		},
	};
}

function documentFromMessages(messages: readonly Message[]): ConversationDocument {
	let document = createEmptyConversationDocument({ sessionId: "session-1", createdAt: 0 });
	for (let index = 0; index < messages.length; index += 1) {
		document = applyStoredEventToConversationDocument(
			document,
			{
				type: "message.appended",
				sessionId: "session-1",
				turnId: "previous-turn",
				message: messages[index] as Message,
				timestamp: index + 1,
			},
			index + 1,
		);
	}
	return document;
}

function createHookRuntime(preCompactOutcome: HookDispatchOutcome = emptyHookOutcome()) {
	return {
		runPreCompact: vi.fn(async () => preCompactOutcome),
		runPostCompact: vi.fn(async () => emptyHookOutcome()),
		markSessionStart: vi.fn(),
	} satisfies CodingAgentContextRuntimeOptions["hookRuntime"];
}

function createExtensionRuntime(
	overrides: Partial<CodingAgentCompactionExtensionRuntime>,
): CodingAgentCompactionExtensionRuntime {
	return { beforeCompaction: async () => undefined, afterCompaction: async () => undefined, ...overrides };
}

function emptyHookOutcome(): HookDispatchOutcome {
	return {
		shouldStop: false,
		shouldBlock: false,
		additionalContexts: [],
		continuationFragments: [],
		runs: [],
	};
}

function compactingSettings(): CompactionSettings {
	return {
		enabled: true,
		reserveTokens: 20,
		minFreePercent: 20,
		keepRecentTokens: 1,
	};
}

function userMessage(text: string, timestamp: number): UserMessage {
	return { role: "user", content: text, timestamp };
}

function userImageMessage(data: string, timestamp: number): UserMessage {
	return { role: "user", content: [{ type: "image", data, mimeType: "image/png" }], timestamp };
}

function assistantMessage(text: string, totalTokens: number, timestamp: number): AssistantMessage {
	return {
		role: "assistant",
		content: [{ type: "text", text }],
		api: MODEL.api,
		provider: MODEL.provider,
		model: MODEL.id,
		usage: {
			input: totalTokens,
			// 有内容的回复总会计入输出；0 输出会被当成网关的占位用量。
			output: 1,
			cacheRead: 0,
			cacheWrite: 0,
			totalTokens,
			cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 },
		},
		stopReason: "stop",
		timestamp,
	};
}

function thinkingAssistantMessage(thinking: string, timestamp: number): AssistantMessage {
	return {
		...assistantMessage("", 1, timestamp),
		content: [{ type: "thinking", thinking }],
	};
}

function overflowAssistantMessage(timestamp: number): AssistantMessage {
	return {
		...assistantMessage("prompt is too long", 0, timestamp),
		stopReason: "error",
		errorMessage: "prompt is too long: 101 tokens > 100 maximum",
	};
}

function toolResultMessage(index: number): Extract<Message, { role: "toolResult" }> {
	return {
		role: "toolResult",
		toolCallId: `call-${index}`,
		toolName: "read",
		content: [{ type: "text", text: `result-${index}` }],
		isError: false,
		timestamp: 1,
	};
}

function messageText(message: Message | undefined): string {
	if (!message) return "";
	if (typeof message.content === "string") return message.content;
	return message.content
		.filter((item): item is Extract<(typeof message.content)[number], { type: "text" }> => item.type === "text")
		.map(({ text }) => text)
		.join("");
}

const MODEL: Model<Api> = {
	id: "model",
	name: "Model",
	api: "openai-responses",
	provider: "test",
	baseUrl: "https://example.test",
	reasoning: true,
	input: ["text"],
	cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
	contextWindow: 100,
	maxTokens: 20,
};

function deferred<T>(): { readonly promise: Promise<T>; resolve(value: T): void } {
	let resolve: (value: T) => void = () => undefined;
	const promise = new Promise<T>((settle) => {
		resolve = settle;
	});
	return { promise, resolve };
}

type SummaryGenerator = NonNullable<CodingAgentContextRuntimeOptions["generateCompaction"]>;

interface SummaryRequest {
	readonly model: Model<Api>;
	readonly apiKey: string;
	readonly customInstructions: string | undefined;
	readonly signal: AbortSignal;
	readonly context: Parameters<SummaryGenerator>[5];
}

/**
 * Stands in for the summary model and keeps every request the runtime sent it, in order.
 * How many summaries a turn pays for, and with which model, key and reasoning, is the outcome these tests pin.
 */
function summaryModel(answer: (preparation: CompactionPreparation, signal: AbortSignal) => Promise<CompactionResult>): {
	readonly generateCompaction: SummaryGenerator;
	readonly requests: readonly SummaryRequest[];
} {
	const requests: SummaryRequest[] = [];
	return {
		requests,
		generateCompaction: (preparation, model, apiKey, customInstructions, signal, context) => {
			requests.push({ model, apiKey, customInstructions, signal, context });
			return answer(preparation, signal);
		},
	};
}

function summaryOf(preparation: CompactionPreparation): CompactionResult {
	return {
		summary: "summary",
		firstKeptEntryId: preparation.firstKeptEntryId,
		tokensBefore: preparation.tokensBefore,
	};
}
