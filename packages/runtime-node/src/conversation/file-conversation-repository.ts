import { randomUUID } from "node:crypto";
import { appendFile, mkdir, rename, rm, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import {
	applyConversationDocumentCommand,
	applyStoredEventToConversationDocument,
	type ConversationDocument,
	type ConversationDocumentCommand,
	type ConversationDocumentCommandResult,
	type ConversationDocumentEntry,
	type ConversationDocumentForkResult,
	type ConversationDocumentStore,
	conversationDocumentEntry,
	conversationDocumentEntryPersistence,
	createEmptyConversationDocument,
	createSeededConversationDocument,
	extractConversationEntryText,
	nativeConversationEntryId,
	resolveConversationUserTurnTip,
	selectConversationDocumentEntries,
	selectConversationDocumentModelMessages,
} from "@vetta/runtime-core/conversation";
import {
	type AppendResult,
	type ContinueConversationInput,
	type ConversationContinuationResult,
	type ConversationContinuationStore,
	type ConversationMetadata,
	type ConversationRepository,
	type ConversationSnapshot,
	type CreateConversationInput,
	FailInterruptedTurnRecoveryPolicy,
	type StoredConversation,
	type StoredSessionEvent,
} from "@vetta/runtime-core/kernel";
import {
	CONVERSATION_SCHEMA_VERSION,
	CONVERSATION_STORAGE_ERROR_CODES,
	type ConversationContinuationSeedRecord,
	type ConversationDocumentOperationRecord,
	type ConversationEventRecord,
	type ConversationFileHeader,
	type ConversationSnapshotRecord,
	ConversationStorageError,
	isConversationContinuationSeedRecord,
	isConversationDocumentCommand,
	isConversationSnapshot,
} from "@vetta/runtime-storage/conversation";
import {
	conversationFromFile,
	createDocumentEntryReference,
	documentFromFile,
	encodeConversationSessionId,
	type ParsedConversationFile,
	serializeConversationLine,
	validateConversationEvent,
} from "./conversation-file-codec.js";
import { acquireConversationFileLock } from "./conversation-file-lock.js";
import { publishConversationFileExclusive } from "./conversation-file-publisher.js";
import { nodeErrorCode } from "./node-error-code.js";
import { ParsedConversationFileCache, type ParsedConversationState } from "./parsed-conversation-file-cache.js";

export interface FileConversationRepositoryOptions {
	readonly rootDir: string;
	readonly maxCacheEntries?: number;
	readonly maxCacheBytes?: number;
}

export class FileConversationRepository
	implements ConversationRepository, ConversationDocumentStore, ConversationContinuationStore
{
	private readonly rootDir: string;
	private readonly queues = new Map<string, Promise<void>>();
	private readonly parsedFiles: ParsedConversationFileCache;
	private closed = false;

	constructor(options: FileConversationRepositoryOptions) {
		this.rootDir = resolve(options.rootDir);
		this.parsedFiles = new ParsedConversationFileCache(options.maxCacheEntries, options.maxCacheBytes);
	}

	/** Stable absolute path used by a composition root as the session identity path. */
	resolveConversationPath(sessionId: string): string {
		return this.conversationPath(sessionId);
	}

	/** Stable absolute directory containing this repository's session artifacts. */
	resolveSessionDirectory(): string {
		return this.rootDir;
	}

	async create(input: CreateConversationInput): Promise<ConversationMetadata> {
		this.assertOpen();
		return this.exclusive(input.sessionId, async () => {
			await this.ensureRoot();
			const header: ConversationFileHeader = {
				recordType: "conversation.header",
				schemaVersion: CONVERSATION_SCHEMA_VERSION,
				sessionId: input.sessionId,
				createdAt: input.createdAt,
				...(input.agentId ? { agentId: input.agentId } : {}),
				...(input.cwd ? { cwd: input.cwd } : {}),
			};
			const path = this.conversationPath(input.sessionId);
			try {
				await publishConversationFileExclusive(path, serializeConversationLine(header));
			} catch (error) {
				if (nodeErrorCode(error) === "EEXIST") {
					throw new ConversationStorageError(
						CONVERSATION_STORAGE_ERROR_CODES.ALREADY_EXISTS,
						`Conversation already exists: ${input.sessionId}`,
						{ cause: error },
					);
				}
				throw error;
			}
			return {
				sessionId: input.sessionId,
				createdAt: input.createdAt,
				version: 0,
			};
		});
	}

	async load(sessionId: string): Promise<StoredConversation> {
		this.assertOpen();
		return this.exclusive(sessionId, () => this.withFileLock(sessionId, () => this.readConversation(sessionId)));
	}

	async readDocument(sessionId: string): Promise<ConversationDocument> {
		this.assertOpen();
		return this.exclusive(sessionId, () =>
			this.withFileLock(sessionId, async () => (await this.readParsed(sessionId)).document()),
		);
	}

	async execute(
		sessionId: string,
		expectedRevision: number | null,
		command: ConversationDocumentCommand,
	): Promise<ConversationDocumentCommandResult> {
		this.assertOpen();
		if (!isConversationDocumentCommand(command)) {
			throw new ConversationStorageError(
				CONVERSATION_STORAGE_ERROR_CODES.INVALID_COMMAND,
				`Command for ${sessionId} does not match the conversation document command schema`,
			);
		}
		if (
			expectedRevision === null &&
			command.type !== "session.name.set" &&
			command.type !== "custom.append" &&
			command.type !== "entry.label.set"
		) {
			throw new ConversationStorageError(
				CONVERSATION_STORAGE_ERROR_CODES.INVALID_COMMAND,
				`Command ${command.type} requires an expected conversation document revision`,
			);
		}
		return this.exclusive(sessionId, () =>
			this.withFileLock(sessionId, async () => {
				const parsed = await this.readParsed(sessionId);
				const { file } = parsed;
				if (file.header.schemaVersion !== CONVERSATION_SCHEMA_VERSION) {
					throw new ConversationStorageError(
						CONVERSATION_STORAGE_ERROR_CODES.READ_ONLY,
						`Conversation ${sessionId} uses read-only schema version ${file.header.schemaVersion}`,
					);
				}
				const document = parsed.document();
				if (expectedRevision !== null && document.revision !== expectedRevision) {
					throw new ConversationStorageError(
						CONVERSATION_STORAGE_ERROR_CODES.DOCUMENT_VERSION_CONFLICT,
						`Conversation document ${sessionId} is at revision ${document.revision}, expected ${expectedRevision}`,
					);
				}
				const result = applyConversationDocumentCommand(document, command);
				if (!result.changed) return result;
				const record: ConversationDocumentOperationRecord = {
					recordType: "conversation.document.operation",
					schemaVersion: CONVERSATION_SCHEMA_VERSION,
					revision: result.document.revision,
					command,
				};
				await this.parsedFiles.append(this.conversationPath(sessionId), sessionId, parsed, [record]);
				return result;
			}),
		);
	}

	async fork(sessionId: string, entryId: string): Promise<ConversationDocumentForkResult> {
		this.assertOpen();
		return this.exclusive(sessionId, () =>
			this.withFileLock(sessionId, async () => {
				const file = await this.readConversationFile(sessionId);
				if (file.header.schemaVersion !== CONVERSATION_SCHEMA_VERSION) {
					throw new ConversationStorageError(
						CONVERSATION_STORAGE_ERROR_CODES.READ_ONLY,
						`Conversation ${sessionId} uses read-only schema version ${file.header.schemaVersion}`,
					);
				}
				return this.writeFork(sessionId, entryId, file);
			}),
		);
	}

	async continueConversation(input: ContinueConversationInput): Promise<ConversationContinuationResult> {
		this.assertOpen();
		return this.exclusive(input.sourceSessionId, () =>
			this.withFileLock(input.sourceSessionId, async () => {
				const sourceFile = await this.readConversationFile(input.sourceSessionId);
				if (sourceFile.header.schemaVersion !== CONVERSATION_SCHEMA_VERSION) {
					throw new ConversationStorageError(
						CONVERSATION_STORAGE_ERROR_CODES.READ_ONLY,
						`Conversation ${input.sourceSessionId} uses read-only schema version ${sourceFile.header.schemaVersion}`,
					);
				}
				const sourceConversation = conversationFromFile(input.sourceSessionId, sourceFile);
				if (sourceConversation.version !== input.expectedVersion) {
					throw new ConversationStorageError(
						CONVERSATION_STORAGE_ERROR_CODES.VERSION_CONFLICT,
						`Conversation ${input.sourceSessionId} is at version ${sourceConversation.version}, expected ${input.expectedVersion}`,
					);
				}
				const recoveryPlan = new FailInterruptedTurnRecoveryPolicy().plan(sourceConversation);
				if (recoveryPlan.status !== "interrupt" || recoveryPlan.turnId !== input.turnId) {
					throw new ConversationStorageError(
						CONVERSATION_STORAGE_ERROR_CODES.INVALID_COMMAND,
						`Conversation ${sourceConversation.sessionId} cannot continue inactive turn ${input.turnId}`,
					);
				}

				const sourceDocument = documentFromFile(input.sourceSessionId, sourceFile);
				const carried = buildContinuationEntries(sourceDocument);
				if (!carried) {
					throw new ConversationStorageError(
						CONVERSATION_STORAGE_ERROR_CODES.INVALID_COMMAND,
						`Conversation ${input.sourceSessionId} has no compaction boundary to continue from`,
					);
				}

				const sessionId = randomUUID();
				const sourceSessionPath = this.conversationPath(input.sourceSessionId);
				const sessionPath = this.conversationPath(sessionId);
				const header: ConversationFileHeader = {
					recordType: "conversation.header",
					schemaVersion: CONVERSATION_SCHEMA_VERSION,
					sessionId,
					createdAt: input.timestamp,
					agentId: sourceFile.header.agentId,
					cwd: sourceFile.header.cwd,
					parentSessionPath: sourceSessionPath,
					parentEntryId: carried.sourceEntryId,
				};
				const seedCandidate: unknown = {
					recordType: "conversation.continuation.seed",
					schemaVersion: CONVERSATION_SCHEMA_VERSION,
					sourceSessionId: input.sourceSessionId,
					sourceSessionPath,
					sourceEntryId: carried.sourceEntryId,
					reason: input.reason,
					entries: carried.entries,
					activeLeafId: carried.activeLeafId,
				};
				if (!isConversationContinuationSeedRecord(seedCandidate)) {
					throw new ConversationStorageError(
						CONVERSATION_STORAGE_ERROR_CODES.CORRUPT,
						`Conversation ${input.sourceSessionId} produced an invalid continuation seed`,
					);
				}
				const seed: ConversationContinuationSeedRecord = seedCandidate;
				const continuedEvent = {
					type: "turn.continued",
					sessionId,
					turnId: input.turnId,
					sourceSessionId: input.sourceSessionId,
					snapshotId: input.snapshotId,
					reason: input.reason,
					timestamp: input.timestamp,
				} as const;
				const continuedRecord = {
					recordType: "conversation.event",
					schemaVersion: CONVERSATION_SCHEMA_VERSION,
					sequence: 1,
					event: continuedEvent,
					documentEntry: null,
				} satisfies ConversationEventRecord;
				const transferredEvent = {
					type: "turn.transferred",
					sessionId: input.sourceSessionId,
					turnId: input.turnId,
					targetSessionId: sessionId,
					reason: input.reason,
					timestamp: input.timestamp,
				} as const;
				const transferredRecord = {
					recordType: "conversation.event",
					schemaVersion: CONVERSATION_SCHEMA_VERSION,
					sequence: input.expectedVersion + 1,
					event: transferredEvent,
					documentEntry: null,
				} satisfies ConversationEventRecord;
				validateConversationEvent(sessionId, continuedEvent);
				validateConversationEvent(input.sourceSessionId, transferredEvent);

				const seedDocument = createSeededConversationDocument(
					{
						sessionId,
						createdAt: input.timestamp,
						agentId: header.agentId,
						cwd: header.cwd,
						parentSessionPath: sourceSessionPath,
						parentEntryId: carried.sourceEntryId,
					},
					carried.entries,
					carried.activeLeafId,
				);
				const seedConversation: StoredConversation = {
					sessionId,
					createdAt: input.timestamp,
					version: 0,
					messages: selectConversationDocumentModelMessages(seedDocument),
					events: [],
				};

				await this.ensureRoot();
				let targetPublished = false;
				try {
					await publishConversationFileExclusive(
						sessionPath,
						[
							serializeConversationLine(header),
							serializeConversationLine(seed),
							serializeConversationLine(continuedRecord),
						].join(""),
					);
					targetPublished = true;
					this.parsedFiles.forget(input.sourceSessionId);
					await appendFile(sourceSessionPath, serializeConversationLine(transferredRecord), "utf8");
				} catch (error) {
					if (targetPublished) await rm(sessionPath, { force: true });
					throw error;
				}

				return {
					sourceSessionId: input.sourceSessionId,
					sourceSessionPath,
					sourceVersion: input.expectedVersion + 1,
					sessionId,
					sessionDirectory: this.rootDir,
					sessionPath,
					version: 1,
					seedConversation,
					seedDocument,
					transferredEvent,
					continuedEvent,
				};
			}),
		);
	}

	async append(
		sessionId: string,
		expectedVersion: number,
		events: readonly StoredSessionEvent[],
	): Promise<AppendResult> {
		this.assertOpen();
		return this.exclusive(sessionId, () =>
			this.withFileLock(sessionId, async () => {
				const parsed = await this.readParsed(sessionId);
				const { file } = parsed;
				const version = file.eventRecords.length;
				if (version !== expectedVersion) {
					throw new ConversationStorageError(
						CONVERSATION_STORAGE_ERROR_CODES.VERSION_CONFLICT,
						`Conversation ${sessionId} is at version ${version}, expected ${expectedVersion}`,
					);
				}
				for (const event of events) validateConversationEvent(sessionId, event);
				if (events.length === 0) return { version: expectedVersion };

				let document = parsed.document();
				const records = events.map((event, index) => {
					const sequence = expectedVersion + index + 1;
					if (file.header.schemaVersion !== CONVERSATION_SCHEMA_VERSION) {
						return {
							recordType: "conversation.event" as const,
							schemaVersion: file.header.schemaVersion,
							sequence,
							event,
						};
					}
					const documentEntry = createDocumentEntryReference(event, sequence, document.activeLeafId);
					const record = {
						recordType: "conversation.event" as const,
						schemaVersion: CONVERSATION_SCHEMA_VERSION,
						sequence,
						event,
						documentEntry,
					} satisfies ConversationEventRecord;
					document = applyStoredEventToConversationDocument(document, event, sequence, documentEntry ?? undefined);
					return record;
				});
				await this.parsedFiles.append(this.conversationPath(sessionId), sessionId, parsed, records);
				return {
					version: expectedVersion + events.length,
				};
			}),
		);
	}

	async saveSnapshot(sessionId: string, snapshot: ConversationSnapshot): Promise<void> {
		this.assertOpen();
		await this.exclusive(sessionId, () =>
			this.withFileLock(sessionId, async () => {
				if (!isConversationSnapshot(snapshot)) {
					throw new ConversationStorageError(
						CONVERSATION_STORAGE_ERROR_CODES.INVALID_EVENT,
						`Snapshot for ${sessionId} does not match the conversation snapshot schema`,
					);
				}
				if (snapshot.sessionId !== sessionId) {
					throw new ConversationStorageError(
						CONVERSATION_STORAGE_ERROR_CODES.INVALID_EVENT,
						`Snapshot session ${snapshot.sessionId} does not match ${sessionId}`,
					);
				}
				const conversation = await this.readConversation(sessionId);
				if (snapshot.version !== conversation.version) {
					throw new ConversationStorageError(
						CONVERSATION_STORAGE_ERROR_CODES.VERSION_CONFLICT,
						`Snapshot version ${snapshot.version} does not match conversation version ${conversation.version}`,
					);
				}
				await this.ensureRoot();
				const record: ConversationSnapshotRecord = {
					recordType: "conversation.snapshot",
					schemaVersion: CONVERSATION_SCHEMA_VERSION,
					snapshot,
				};
				const target = this.snapshotPath(sessionId);
				const temporary = `${target}.${randomUUID()}.tmp`;
				try {
					await writeFile(temporary, `${JSON.stringify(record)}\n`, {
						encoding: "utf8",
						flag: "wx",
					});
					await rename(temporary, target);
				} catch (error) {
					await rm(temporary, { force: true });
					throw error;
				}
			}),
		);
	}

	async close(): Promise<void> {
		if (this.closed) return;
		this.closed = true;
		await Promise.all(this.queues.values());
		this.parsedFiles.clear();
	}

	private async readConversation(sessionId: string): Promise<StoredConversation> {
		return conversationFromFile(sessionId, await this.readConversationFile(sessionId));
	}

	private async readConversationFile(sessionId: string): Promise<ParsedConversationFile> {
		return (await this.readParsed(sessionId)).file;
	}

	private async readParsed(sessionId: string): Promise<ParsedConversationState> {
		try {
			return await this.parsedFiles.read(this.conversationPath(sessionId), sessionId);
		} catch (error) {
			if (nodeErrorCode(error) === "ENOENT") {
				throw new ConversationStorageError(
					CONVERSATION_STORAGE_ERROR_CODES.NOT_FOUND,
					`Conversation not found: ${sessionId}`,
					{ cause: error },
				);
			}
			throw error;
		}
	}

	private async writeFork(
		sessionId: string,
		entryId: string,
		file: ParsedConversationFile,
	): Promise<ConversationDocumentForkResult> {
		const document = documentFromFile(sessionId, file);
		const selectedEntry = conversationDocumentEntry(document, entryId);
		const text = extractConversationEntryText(selectedEntry);
		if (
			selectedEntry.type !== "message" ||
			!isObject(selectedEntry.message) ||
			selectedEntry.message.role !== "user"
		) {
			throw new Error("Invalid entry ID for forking");
		}
		const tipId = resolveConversationUserTurnTip(document, entryId);
		const branch = selectConversationDocumentEntries(document, tipId);
		const selectedEntryIds = new Set(branch.map((entry) => entry.id));
		const branchIndexById = new Map(branch.map((entry, index) => [entry.id, index]));
		const selectedTurnIds = new Set(
			file.eventRecords.flatMap((record) => {
				const recordEntryId = eventRecordDocumentEntryId(record);
				return recordEntryId && selectedEntryIds.has(recordEntryId) ? [record.event.turnId] : [];
			}),
		);
		// Implicit entries (turn.failed) derive their ID from the replayed event sequence.
		// If skipping earlier branches/turns shifts any selected implicit entry's sequence,
		// promote the branch prefix through the last selected implicit entry into the fork
		// seed so every entry keeps its exact ID and parent chain without ID collisions.
		let simulatedSequence = 0;
		let lastSelectedImplicitIndex = -1;
		let hasShiftedImplicit = false;
		for (const source of file.records) {
			const replayable = replayableForkRecord(source, {
				turnIds: selectedTurnIds,
				selectedEntryIds,
				skippedEntryIds: NO_ENTRY_IDS,
			});
			if (!replayable) continue;
			simulatedSequence += 1;
			if (replayable.entryId === null) continue;
			if (conversationDocumentEntryPersistence(replayable.event) !== "implicit") continue;
			const branchIndex = branchIndexById.get(replayable.entryId) ?? -1;
			if (branchIndex > lastSelectedImplicitIndex) lastSelectedImplicitIndex = branchIndex;
			if (nativeConversationEntryId(simulatedSequence) !== replayable.entryId) hasShiftedImplicit = true;
		}
		const newSessionId = randomUUID();
		const newPath = this.conversationPath(newSessionId);
		const sourceSessionPath = this.conversationPath(sessionId);
		const header: ConversationFileHeader = {
			recordType: "conversation.header",
			schemaVersion: CONVERSATION_SCHEMA_VERSION,
			sessionId: newSessionId,
			createdAt: Date.now(),
			agentId: file.header.schemaVersion === CONVERSATION_SCHEMA_VERSION ? file.header.agentId : undefined,
			cwd: file.header.schemaVersion === CONVERSATION_SCHEMA_VERSION ? file.header.cwd : undefined,
			parentSessionPath: sourceSessionPath,
			parentEntryId: entryId,
		};
		const sourceSeed = file.seed ?? file.continuationSeed ?? file.importSeed;
		const sourceSeedEntryIds = new Set(sourceSeed?.entries.map((entry) => entry.id) ?? []);
		let lastSeededIndex = -1;
		for (let index = 0; index < branch.length; index += 1) {
			const candidate = branch[index];
			if (candidate && sourceSeedEntryIds.has(candidate.id)) lastSeededIndex = index;
		}
		if (hasShiftedImplicit && lastSelectedImplicitIndex > lastSeededIndex) {
			lastSeededIndex = lastSelectedImplicitIndex;
		}
		const rawSeedEntries =
			lastSeededIndex >= 0 ? rewriteForkSeedEntries(document, branch.slice(0, lastSeededIndex + 1)) : [];
		const seededEntryIds = new Set(rawSeedEntries.map((entry) => entry.id));
		const replayedTurnIds = new Set(
			file.eventRecords.flatMap((record) => {
				const recordEntryId = eventRecordDocumentEntryId(record);
				return recordEntryId && selectedEntryIds.has(recordEntryId) && !seededEntryIds.has(recordEntryId)
					? [record.event.turnId]
					: [];
			}),
		);
		// Counted separately from the sequence simulation above: once the seed is
		// extended, records owned by seeded entries are no longer replayed, so the
		// replayed count can legitimately differ from the simulated sequence.
		let replayedEventCount = 0;
		for (const source of file.records) {
			const replayable = replayableForkRecord(source, {
				turnIds: replayedTurnIds,
				selectedEntryIds,
				skippedEntryIds: seededEntryIds,
			});
			if (replayable) replayedEventCount += 1;
		}
		// Any future append allocates `event-${sequence}` for sequence > replayedEventCount
		// (including implicit turn.failed events). Remap branch/seed `event-N` IDs above
		// replayedEventCount so future appends in the fork can never collide with them.
		const remappedIds = buildForkSafeEntryIdMap(branch, replayedEventCount);
		const seedEntries = rawSeedEntries.map((entry) => remapForkEntry(entry, remappedIds));
		const finalEntries = new Map(branch.map((entry) => [entry.id, remapForkEntry(entry, remappedIds)]));
		const seedCandidate: unknown =
			seedEntries.length === 0
				? undefined
				: {
						recordType: "conversation.continuation.seed",
						schemaVersion: CONVERSATION_SCHEMA_VERSION,
						sourceSessionId: sessionId,
						sourceSessionPath,
						sourceEntryId: entryId,
						reason: "fork",
						entries: seedEntries,
						activeLeafId: seedEntries.at(-1)?.id ?? null,
					};
		if (seedCandidate !== undefined && !isConversationContinuationSeedRecord(seedCandidate)) {
			throw new ConversationStorageError(
				CONVERSATION_STORAGE_ERROR_CODES.CORRUPT,
				`Conversation ${sessionId} produced an invalid fork seed`,
			);
		}
		const seed: ConversationContinuationSeedRecord | undefined = seedCandidate;
		const records: Array<ConversationEventRecord | ConversationDocumentOperationRecord> = [];
		const targetIdentity = {
			sessionId: newSessionId,
			createdAt: header.createdAt,
			agentId: header.agentId,
			cwd: header.cwd,
			parentSessionPath: header.parentSessionPath,
			parentEntryId: header.parentEntryId,
		};
		let targetDocument = seed
			? createSeededConversationDocument(targetIdentity, seed.entries, seed.activeLeafId)
			: createEmptyConversationDocument(targetIdentity);
		let eventSequence = 0;
		for (const source of file.records) {
			if (source.recordType === "conversation.document.operation") {
				const replayed = rewriteForkDocumentOperation(
					source.command,
					finalEntries,
					selectedEntryIds,
					seededEntryIds,
				);
				if (!replayed) continue;
				if (replayed.requiresActiveLeaf && targetDocument.activeLeafId !== replayed.parentId) {
					const selected = applyConversationDocumentCommand(targetDocument, {
						type: "active_leaf.set",
						entryId: replayed.parentId,
					});
					if (selected.changed) {
						records.push({
							recordType: "conversation.document.operation",
							schemaVersion: CONVERSATION_SCHEMA_VERSION,
							revision: selected.document.revision,
							command: { type: "active_leaf.set", entryId: replayed.parentId },
						});
						targetDocument = selected.document;
					}
				}
				const result = applyConversationDocumentCommand(targetDocument, replayed.command);
				records.push({
					recordType: "conversation.document.operation",
					schemaVersion: CONVERSATION_SCHEMA_VERSION,
					revision: result.document.revision,
					command: replayed.command,
				});
				targetDocument = result.document;
				continue;
			}
			const replayable = replayableForkRecord(source, {
				turnIds: replayedTurnIds,
				selectedEntryIds,
				skippedEntryIds: seededEntryIds,
			});
			if (!replayable) continue;
			const entry = replayable.entryId ? finalEntries.get(replayable.entryId) : undefined;
			const persistence = conversationDocumentEntryPersistence(replayable.event);
			eventSequence += 1;
			const forkedEvent = rewriteForkStoredEvent(replayable.event, newSessionId, entry);
			const record = {
				recordType: "conversation.event",
				schemaVersion: CONVERSATION_SCHEMA_VERSION,
				sequence: eventSequence,
				event: forkedEvent,
				documentEntry:
					persistence === "reference" && entry
						? { id: entry.id, parentId: entry.parentId, timestamp: entry.timestamp }
						: null,
			} satisfies ConversationEventRecord;
			records.push(record);
			targetDocument = applyStoredEventToConversationDocument(
				targetDocument,
				record.event,
				record.sequence,
				record.documentEntry ?? undefined,
			);
		}
		await this.ensureRoot();
		await publishConversationFileExclusive(
			newPath,
			[
				serializeConversationLine(header),
				...(seed ? [serializeConversationLine(seed)] : []),
				...records.map(serializeConversationLine),
			].join(""),
		);
		return { sessionId: newSessionId, path: newPath, text };
	}

	private async withFileLock<T>(sessionId: string, operation: () => Promise<T>): Promise<T> {
		await this.ensureRoot();
		const release = await acquireConversationFileLock(this.lockPath(sessionId), sessionId);
		try {
			return await operation();
		} finally {
			await release();
		}
	}

	private async ensureRoot(): Promise<void> {
		await mkdir(this.rootDir, { recursive: true });
	}

	private conversationPath(sessionId: string): string {
		return join(this.rootDir, `${encodeConversationSessionId(sessionId)}.conversation.jsonl`);
	}

	private snapshotPath(sessionId: string): string {
		return join(this.rootDir, `${encodeConversationSessionId(sessionId)}.snapshot.json`);
	}

	private lockPath(sessionId: string): string {
		return `${this.conversationPath(sessionId)}.lock`;
	}

	private assertOpen(): void {
		if (this.closed) {
			throw new ConversationStorageError(
				CONVERSATION_STORAGE_ERROR_CODES.CLOSED,
				"Conversation repository is closed",
			);
		}
	}

	private async exclusive<T>(sessionId: string, operation: () => Promise<T>): Promise<T> {
		const previous = this.queues.get(sessionId) ?? Promise.resolve();
		let release = () => {};
		const gate = new Promise<void>((resolveGate) => {
			release = resolveGate;
		});
		const queued = previous.then(() => gate);
		this.queues.set(sessionId, queued);
		await previous;
		try {
			return await operation();
		} finally {
			release();
			if (this.queues.get(sessionId) === queued) {
				this.queues.delete(sessionId);
			}
		}
	}
}

function isObject(value: unknown): value is Record<string, unknown> {
	return typeof value === "object" && value !== null;
}

function rewriteForkSeedEntries(
	document: ConversationDocument,
	entries: readonly ConversationDocumentEntry[],
): readonly ConversationDocumentEntry[] {
	const selectedIds = new Set(entries.map((entry) => entry.id));
	const sourceById = new Map(document.entries.map((entry) => [entry.id, entry]));
	const resolveSelectedAncestor = (entryId: string): string | undefined => {
		let currentId: string | undefined = entryId;
		const visited = new Set<string>();
		while (currentId && !visited.has(currentId)) {
			if (selectedIds.has(currentId)) return currentId;
			visited.add(currentId);
			currentId = sourceById.get(currentId)?.parentId ?? undefined;
		}
		return undefined;
	};
	return entries.map((entry): ConversationDocumentEntry => {
		if (entry.type === "branch_summary" && entry.fromId !== "root" && !selectedIds.has(entry.fromId)) {
			return { ...entry, fromId: resolveSelectedAncestor(entry.fromId) ?? "root" };
		}
		if (entry.type === "compaction" && !selectedIds.has(entry.firstKeptEntryId)) {
			return { ...entry, firstKeptEntryId: resolveSelectedAncestor(entry.firstKeptEntryId) ?? entry.id };
		}
		if (entry.type === "label" && !selectedIds.has(entry.targetId)) {
			return {
				...entry,
				targetId: resolveSelectedAncestor(entry.targetId) ?? entry.parentId ?? entry.id,
			};
		}
		return entry;
	});
}

function buildContinuationEntries(document: ConversationDocument): {
	readonly sourceEntryId: string;
	readonly entries: readonly ConversationDocumentEntry[];
	readonly activeLeafId: string | null;
} | null {
	const branch = selectConversationDocumentEntries(document);
	let compactionIndex = -1;
	for (let index = branch.length - 1; index >= 0; index -= 1) {
		const entry = branch[index];
		if (entry?.type === "compaction" && entry.summaryMessage) {
			compactionIndex = index;
			break;
		}
	}
	if (compactionIndex < 0) return null;
	const compaction = branch[compactionIndex];
	if (!compaction || compaction.type !== "compaction") return null;
	const firstKeptIndex = branch.findIndex((entry) => entry.id === compaction.firstKeptEntryId);
	if (firstKeptIndex < 0 || firstKeptIndex >= compactionIndex) {
		throw new ConversationStorageError(
			CONVERSATION_STORAGE_ERROR_CODES.CORRUPT,
			`Conversation ${document.identity.sessionId} has an invalid compaction kept tail`,
		);
	}
	const carried = [compaction, ...branch.slice(firstKeptIndex, compactionIndex), ...branch.slice(compactionIndex + 1)];
	const targetIds = new Map(carried.map((entry, index) => [entry.id, `seed-${index + 1}`]));
	const entries: ConversationDocumentEntry[] = [];
	let parentId: string | null = null;
	for (const source of carried) {
		const id = targetIds.get(source.id);
		if (!id) throw new Error(`Continuation entry ID was not allocated for ${source.id}`);
		const entry = rewriteContinuationEntry(source, id, parentId, targetIds);
		entries.push(entry);
		parentId = id;
	}
	const first = entries[0];
	if (!first || first.type !== "compaction") {
		throw new Error("Continuation seed must start with a compaction entry");
	}
	const firstKeptEntryId = entries[1]?.id ?? first.id;
	entries[0] = { ...first, firstKeptEntryId };
	return {
		sourceEntryId: compaction.id,
		entries,
		activeLeafId: entries.at(-1)?.id ?? null,
	};
}

function eventRecordDocumentEntryId(record: ParsedConversationFile["eventRecords"][number]): string | null {
	const persistence = conversationDocumentEntryPersistence(record.event);
	if (persistence === "none") return null;
	if (persistence === "implicit") return nativeConversationEntryId(record.sequence);
	if (record.schemaVersion === CONVERSATION_SCHEMA_VERSION) {
		return record.documentEntry?.id ?? null;
	}
	return nativeConversationEntryId(record.sequence);
}

const NO_ENTRY_IDS: ReadonlySet<string> = new Set<string>();

interface ForkReplayFilters {
	/** `undefined` is a valid turn id: some events (e.g. manual compaction) carry none. */
	readonly turnIds: ReadonlySet<string | undefined>;
	readonly selectedEntryIds: ReadonlySet<string>;
	/** Entries carried by the fork seed; their events must not be replayed on top of it. */
	readonly skippedEntryIds: ReadonlySet<string>;
}

/**
 * Decides whether one record lands in the fork file. The sequence simulation, the
 * replay count and the replay itself must agree on that answer, so the rule lives
 * in exactly one place.
 */
function replayableForkRecord(
	source: ParsedConversationFile["records"][number],
	filters: ForkReplayFilters,
): { readonly event: StoredSessionEvent; readonly entryId: string | null } | null {
	if (source.recordType !== "conversation.event") return null;
	if (!filters.turnIds.has(source.event.turnId)) return null;
	const entryId = eventRecordDocumentEntryId(source);
	if (source.event.type === "message.appended" && !entryId) return null;
	if (entryId && (filters.skippedEntryIds.has(entryId) || !filters.selectedEntryIds.has(entryId))) return null;
	return { event: source.event, entryId };
}

function rewriteForkDocumentOperation(
	command: ConversationDocumentOperationRecord["command"],
	finalEntries: ReadonlyMap<string, ConversationDocumentEntry>,
	selectedEntryIds: ReadonlySet<string>,
	seededEntryIds: ReadonlySet<string>,
): {
	readonly command: ConversationDocumentOperationRecord["command"];
	readonly parentId: string | null;
	readonly requiresActiveLeaf: boolean;
} | null {
	switch (command.type) {
		case "custom.append": {
			if (!selectedEntryIds.has(command.entryId) || seededEntryIds.has(command.entryId)) return null;
			const entry = finalEntries.get(command.entryId);
			if (!entry || entry.type !== "custom") return null;
			return {
				command: {
					type: "custom.append",
					entryId: entry.id,
					customType: entry.customType,
					data: entry.data,
					timestamp: entry.timestamp,
				},
				parentId: entry.parentId,
				requiresActiveLeaf: true,
			};
		}
		case "branch_summary.append": {
			if (!selectedEntryIds.has(command.entryId) || seededEntryIds.has(command.entryId)) return null;
			const entry = finalEntries.get(command.entryId);
			if (!entry || entry.type !== "branch_summary") return null;
			return {
				command: {
					type: "branch_summary.append",
					entryId: entry.id,
					parentId: entry.parentId,
					summary: entry.summary,
					...(entry.details !== undefined ? { details: entry.details } : {}),
					...(entry.fromHook !== undefined ? { fromHook: entry.fromHook } : {}),
					timestamp: entry.timestamp,
				},
				parentId: entry.parentId,
				requiresActiveLeaf: false,
			};
		}
		case "message.append": {
			if (!selectedEntryIds.has(command.record.id) || seededEntryIds.has(command.record.id)) return null;
			const entry = finalEntries.get(command.record.id);
			if (!entry || entry.type !== "message") return null;
			return {
				command:
					entry.id === command.record.id
						? command
						: { type: "message.append", record: { ...command.record, id: entry.id } },
				parentId: entry.parentId,
				requiresActiveLeaf: true,
			};
		}
		case "entry.label.set": {
			if (!selectedEntryIds.has(command.entryId) || seededEntryIds.has(command.entryId)) return null;
			const entry = finalEntries.get(command.entryId);
			if (!entry || entry.type !== "label") return null;
			return {
				command: {
					type: "entry.label.set",
					entryId: entry.id,
					targetId: entry.targetId,
					...(entry.label !== undefined ? { label: entry.label } : {}),
					timestamp: entry.timestamp,
				},
				parentId: entry.parentId,
				requiresActiveLeaf: true,
			};
		}
		default:
			return null;
	}
}

function parseNativeEventEntrySequence(entryId: string): number | null {
	const match = /^event-(\d+)$/.exec(entryId);
	if (!match) return null;
	const sequence = Number(match[1]);
	return Number.isSafeInteger(sequence) && sequence >= 1 ? sequence : null;
}

function buildForkSafeEntryIdMap(
	entries: readonly ConversationDocumentEntry[],
	replayedEventCount: number,
): ReadonlyMap<string, string> {
	const remapped = new Map<string, string>();
	const usedIds = new Set(entries.map((entry) => entry.id));
	for (const entry of entries) {
		const nativeSequence = parseNativeEventEntrySequence(entry.id);
		if (nativeSequence === null || nativeSequence <= replayedEventCount) continue;
		let candidate = `fork-${entry.id}`;
		let suffix = 1;
		while (usedIds.has(candidate)) {
			candidate = `fork-${entry.id}-${suffix}`;
			suffix += 1;
		}
		usedIds.add(candidate);
		remapped.set(entry.id, candidate);
	}
	return remapped;
}

function remapForkEntry(
	entry: ConversationDocumentEntry,
	remappedIds: ReadonlyMap<string, string>,
): ConversationDocumentEntry {
	if (remappedIds.size === 0) return entry;
	const id = remappedIds.get(entry.id) ?? entry.id;
	const parentId = entry.parentId ? (remappedIds.get(entry.parentId) ?? entry.parentId) : null;
	switch (entry.type) {
		case "compaction":
			return {
				...entry,
				id,
				parentId,
				firstKeptEntryId: remappedIds.get(entry.firstKeptEntryId) ?? entry.firstKeptEntryId,
			};
		case "branch_summary":
			return {
				...entry,
				id,
				parentId,
				fromId: entry.fromId === "root" ? "root" : (remappedIds.get(entry.fromId) ?? entry.fromId),
			};
		case "label":
			return {
				...entry,
				id,
				parentId,
				targetId: remappedIds.get(entry.targetId) ?? entry.targetId,
			};
		case "tool_timing":
			return { ...entry, id, parentId, phases: [...entry.phases] };
		default:
			return { ...entry, id, parentId };
	}
}

function rewriteForkStoredEvent(
	event: StoredSessionEvent,
	newSessionId: string,
	entry: ConversationDocumentEntry | undefined,
): StoredSessionEvent {
	if (event.type === "context.compacted" && "firstKeptEntryId" in event.record && entry?.type === "compaction") {
		return {
			...event,
			sessionId: newSessionId,
			record: {
				...event.record,
				firstKeptEntryId: entry.firstKeptEntryId,
			},
		};
	}
	return { ...event, sessionId: newSessionId };
}

function rewriteContinuationEntry(
	entry: ConversationDocumentEntry,
	id: string,
	parentId: string | null,
	targetIds: ReadonlyMap<string, string>,
): ConversationDocumentEntry {
	switch (entry.type) {
		case "compaction":
			return { ...entry, id, parentId };
		case "branch_summary":
			return { ...entry, id, parentId, fromId: targetIds.get(entry.fromId) ?? entry.fromId };
		case "label":
			return { ...entry, id, parentId, targetId: targetIds.get(entry.targetId) ?? entry.targetId };
		case "tool_timing":
			return { ...entry, id, parentId, phases: [...entry.phases] };
		default:
			return { ...entry, id, parentId };
	}
}
