import type { Message } from "@vetta/ai";
import type {
	AssistantTurnTiming,
	HistoryEntry,
	HistoryMessageBranch,
	PromptAttachmentRef,
	PromptResourceRef,
} from "../contracts.js";
import type { RuntimeFailureDetails, RuntimeFailureOrigin } from "../failure-contract.js";
import type {
	ConversationDocument,
	ConversationDocumentCustomEntry,
	ConversationDocumentCustomMessageEntry,
	ConversationDocumentEntry,
} from "./document.js";

const ASSISTANT_TURN_TIMING_TYPE = "vetta.assistant_turn_timing";
const PROMPT_RESOURCE_REFERENCE_TYPE = "prompt_resource_reference";
const PROMPT_ATTACHMENT_CONTEXT_TYPE = "prompt_attachment_context";
const PROMPT_ATTACHMENT_REFERENCE_TYPE = "prompt_attachment_reference";
const PROMPT_REJECTED_TYPE = "prompt_rejected";
const TURN_FAILED_TYPE = "turn_failed";

export function selectConversationDocumentBranch(document: ConversationDocument): ConversationDocumentEntry[] {
	return selectBranch(indexDocument(document));
}

/**
 * 一份文档的历史投影，连同下一次增量投影要用的依据。
 *
 * `history` 里的条目投影出来之后不再改动；下一次投影复用的前缀与这里是同一批对象，
 * 调用方可以按引用比较找出变化的位置。
 */
export interface ConversationHistoryProjection {
	readonly history: HistoryEntry[];
	/** 投影时的文档节点；判断下一份文档是否只是在它后面追加。 */
	readonly entries: readonly ConversationDocumentEntry[];
	/** 投影所依据的活动分支，从根到叶。 */
	readonly branch: readonly ConversationDocumentEntry[];
	/** `historyEnds[k]` 是投影完 `branch[k]` 时 `history` 的长度。 */
	readonly historyEnds: readonly number[];
}

export function projectConversationDocumentHistory(document: ConversationDocument): HistoryEntry[] {
	return projectConversationHistory(document).history;
}

/**
 * 投影文档历史；传入上一次的投影时，复用两条分支共同前缀上已经投影好的条目，只投影其后的节点。
 * 结果与不传 `previous` 时逐项相等。
 */
export function projectConversationHistory(
	document: ConversationDocument,
	previous?: ConversationHistoryProjection,
): ConversationHistoryProjection {
	const documentIndex = indexDocument(document);
	const branch = selectBranch(documentIndex);
	const allUserEntries = document.entries.filter(isVisibleUserMessageEntry);
	const reused = previous ? reusableBranchPrefix(previous, document.entries, branch) : 0;
	const history = previous && reused > 0 ? previous.history.slice(0, previous.historyEnds[reused - 1]) : [];
	const historyEnds = previous && reused > 0 ? previous.historyEnds.slice(0, reused) : [];
	for (let index = reused; index < branch.length; index++) {
		appendEntryHistory(history, branch[index] as ConversationDocumentEntry, documentIndex, allUserEntries);
		historyEnds.push(history.length);
	}
	return { history, entries: document.entries, branch, historyEnds };
}

/**
 * 上一次投影里还能原样复用的分支节点数。
 *
 * 除用户消息外，每个节点的投影只取决于它自己；用户消息还带着「同一位置有几个版本」的分支信息，
 * 取决于整份文档里的用户消息。文档只是追加、且新增的用户消息都落在新分支未复用的部分时，
 * 新消息都是复用部分的后代，不会成为其中任何用户消息的另一个版本，复用才成立；其余情况整份重投影。
 */
function reusableBranchPrefix(
	previous: ConversationHistoryProjection,
	entries: readonly ConversationDocumentEntry[],
	branch: readonly ConversationDocumentEntry[],
): number {
	if (entries.length < previous.entries.length) return 0;
	for (let index = 0; index < previous.entries.length; index++) {
		if (entries[index] !== previous.entries[index]) return 0;
	}
	let common = 0;
	const limit = Math.min(previous.branch.length, branch.length);
	while (common < limit && previous.branch[common] === branch[common]) common++;
	if (common === 0) return 0;
	const unreused = new Set(branch.slice(common));
	for (let index = previous.entries.length; index < entries.length; index++) {
		const added = entries[index] as ConversationDocumentEntry;
		if (isVisibleUserMessageEntry(added) && !unreused.has(added)) return 0;
	}
	return common;
}

function indexDocument(document: ConversationDocument): DocumentIndex {
	return { byId: new Map(document.entries.map((entry) => [entry.id, entry])), leafId: document.activeLeafId };
}

interface DocumentIndex {
	readonly byId: ReadonlyMap<string, ConversationDocumentEntry>;
	readonly leafId: string | null;
}

function selectBranch({ byId, leafId }: DocumentIndex): ConversationDocumentEntry[] {
	const branch: ConversationDocumentEntry[] = [];
	let current = leafId ? byId.get(leafId) : undefined;
	while (current) {
		branch.push(current);
		current = current.parentId ? byId.get(current.parentId) : undefined;
	}
	return branch.reverse();
}

function appendEntryHistory(
	history: HistoryEntry[],
	entry: ConversationDocumentEntry,
	{ byId }: DocumentIndex,
	allUserEntries: readonly ConversationDocumentEntry[],
): void {
	if (entry.type === "message") {
		if (entry.origin?.kind === "continuation") return;
		if (!isHistoryMessage(entry.message)) return;
		const historyEntry: HistoryEntry = {
			type: "message",
			entryId: entry.id,
			parentId: entry.parentId,
			...(entry.kind !== undefined || entry.turnId ? { turnId: entry.turnId } : {}),
			...(entry.kind === undefined && entry.messageId ? { messageId: entry.messageId } : {}),
			message: entry.message,
		};
		if (entry.message.role === "user") {
			const branchInfo = buildUserBranch(entry, byId, allUserEntries);
			if (branchInfo) historyEntry.branch = branchInfo;
		}
		history.push(historyEntry);
		return;
	}
	if (entry.type === "compaction") {
		history.push({
			type: "compaction",
			entryId: entry.id,
			summary: entry.summary,
			tokensBefore: entry.tokensBefore,
			...(entry.turnId === undefined ? {} : { turnId: entry.turnId }),
			timestamp: entry.timestamp,
		});
		return;
	}
	if (entry.type === "custom") {
		if (entry.customType === ASSISTANT_TURN_TIMING_TYPE) {
			const timing = parseAssistantTurnTiming(entry);
			if (timing) history.push({ type: "assistant_turn_timing", timing, timestamp: entry.timestamp });
			return;
		}
		if (entry.customType === PROMPT_REJECTED_TYPE) {
			appendPromptRejectedHistory(history, entry);
			return;
		}
		if (entry.customType === TURN_FAILED_TYPE) appendTurnFailedHistory(history, entry);
		return;
	}
	if (entry.type === "custom_message") appendCustomMessageHistory(history, entry);
	if (entry.type === "tool_timing") {
		history.push({
			type: "tool_timing",
			toolCallId: entry.toolCallId,
			toolName: entry.toolName,
			startedAt: entry.startedAt,
			durationMs: entry.durationMs,
			phases: [...entry.phases],
			timestamp: entry.timestamp,
		});
	}
}

function isHistoryMessage(value: unknown): value is Message {
	if (!isRecord(value)) return false;
	return value.role === "user" || value.role === "assistant" || value.role === "toolResult";
}

function isVisibleUserMessageEntry(
	entry: ConversationDocumentEntry,
): entry is ConversationDocumentEntry & { readonly type: "message"; readonly message: Message & { role: "user" } } {
	return (
		entry.type === "message" &&
		entry.origin?.kind !== "continuation" &&
		isRecord(entry.message) &&
		entry.message.role === "user"
	);
}

function isTransparentTreeEntry(entry: ConversationDocumentEntry): boolean {
	if (entry.type === "message") {
		if (!isRecord(entry.message)) return true;
		return entry.message.role !== "user" && entry.message.role !== "assistant" && entry.message.role !== "toolResult";
	}
	return entry.type !== "compaction";
}

function structuralParentId(
	entry: ConversationDocumentEntry,
	byId: ReadonlyMap<string, ConversationDocumentEntry>,
): string | null {
	let currentId = entry.parentId;
	while (currentId) {
		const parent = byId.get(currentId);
		if (!parent) return currentId;
		if (!isTransparentTreeEntry(parent)) return currentId;
		currentId = parent.parentId;
	}
	return null;
}

function isAncestorOf(
	ancestorId: string,
	nodeId: string,
	byId: ReadonlyMap<string, ConversationDocumentEntry>,
): boolean {
	let current = byId.get(nodeId);
	while (current?.parentId) {
		if (current.parentId === ancestorId) return true;
		current = byId.get(current.parentId);
	}
	return false;
}

function buildUserBranch(
	entry: ConversationDocumentEntry,
	byId: ReadonlyMap<string, ConversationDocumentEntry>,
	allUserEntries: readonly ConversationDocumentEntry[],
): HistoryMessageBranch | undefined {
	const parentId = structuralParentId(entry, byId);
	const candidates = allUserEntries.filter((candidate) => structuralParentId(candidate, byId) === parentId);
	if (candidates.length === 0) return undefined;
	const directSiblings = candidates.filter((candidate) => candidate.parentId === entry.parentId);
	const versions =
		directSiblings.length > 1
			? directSiblings
			: candidates.filter(
					(candidate) =>
						!candidates.some((other) => other.id !== candidate.id && isAncestorOf(other.id, candidate.id, byId)),
				);
	versions.sort((left, right) => new Date(left.timestamp).getTime() - new Date(right.timestamp).getTime());
	const siblings = versions.map((candidate) => candidate.id);
	const index = siblings.indexOf(entry.id);
	return index < 0 ? undefined : { siblings, index };
}

function parseAssistantTurnTiming(entry: ConversationDocumentCustomEntry): AssistantTurnTiming | undefined {
	if (!isRecord(entry.data)) return undefined;
	const { startedAt, endedAt, durationMs } = entry.data;
	if (![startedAt, endedAt, durationMs].every((value) => typeof value === "number" && Number.isFinite(value))) {
		return undefined;
	}
	return { startedAt: startedAt as number, endedAt: endedAt as number, durationMs: durationMs as number };
}

function appendPromptRejectedHistory(history: HistoryEntry[], entry: ConversationDocumentCustomEntry): void {
	if (!isRecord(entry.data)) return;
	const text = typeof entry.data.text === "string" ? entry.data.text.trim() : "";
	const message = typeof entry.data.error === "string" ? entry.data.error.trim() : "";
	if (text) {
		history.push({
			type: "message",
			message: { role: "user", content: text, timestamp: new Date(entry.timestamp).getTime() },
		});
	}
	if (message) history.push({ type: "error", entryId: entry.id, message, timestamp: entry.timestamp });
}

function appendTurnFailedHistory(history: HistoryEntry[], entry: ConversationDocumentCustomEntry): void {
	if (!isRecord(entry.data) || !isRecord(entry.data.error)) return;
	const message = typeof entry.data.error.message === "string" ? entry.data.error.message.trim() : "";
	if (!message) return;
	const code = typeof entry.data.error.code === "string" ? entry.data.error.code : undefined;
	const retryable = typeof entry.data.error.retryable === "boolean" ? entry.data.error.retryable : undefined;
	const origin = parseFailureOrigin(entry.data.error.origin);
	const details = parseFailureDetails(entry.data.error.details);
	const turnId = typeof entry.data.turnId === "string" ? entry.data.turnId : undefined;
	history.push({
		type: "error",
		entryId: entry.id,
		code,
		...(retryable === undefined ? {} : { retryable }),
		...(origin === undefined ? {} : { origin }),
		...(details === undefined ? {} : { details }),
		message,
		timestamp: entry.timestamp,
		...(turnId ? { turnId } : {}),
	});
}

function parseFailureOrigin(value: unknown): RuntimeFailureOrigin | undefined {
	if (value === "runtime" || value === "provider" || value === "tool" || value === "extension") return value;
	// Historical/product-owned origins are normalized at the persistence boundary
	// instead of becoming permanent Runtime vocabulary.
	return typeof value === "string" && value.trim().length > 0 ? "extension" : undefined;
}

function parseFailureDetails(value: unknown): RuntimeFailureDetails | undefined {
	if (!isRecord(value)) return undefined;
	const details: {
		statusCode?: number;
		provider?: string;
		modelId?: string;
		requestId?: string;
		providerCode?: string;
		phase?: RuntimeFailureDetails["phase"];
		retryAfterMs?: number;
	} = {};
	if (typeof value.statusCode === "number" && Number.isFinite(value.statusCode)) details.statusCode = value.statusCode;
	if (typeof value.provider === "string" && value.provider.trim()) details.provider = value.provider.trim();
	if (typeof value.modelId === "string" && value.modelId.trim()) details.modelId = value.modelId.trim();
	if (typeof value.requestId === "string" && value.requestId.trim()) details.requestId = value.requestId.trim();
	if (typeof value.providerCode === "string" && value.providerCode.trim())
		details.providerCode = value.providerCode.trim();
	if (
		value.phase === "resolve" ||
		value.phase === "request" ||
		value.phase === "response" ||
		value.phase === "stream" ||
		value.phase === "decode"
	) {
		details.phase = value.phase;
	}
	if (typeof value.retryAfterMs === "number" && Number.isFinite(value.retryAfterMs))
		details.retryAfterMs = value.retryAfterMs;
	return Object.keys(details).length > 0 ? details : undefined;
}

function appendCustomMessageHistory(history: HistoryEntry[], entry: ConversationDocumentCustomMessageEntry): void {
	if (entry.customType === PROMPT_RESOURCE_REFERENCE_TYPE) {
		const promptRef = parsePromptResourceRef(entry);
		if (promptRef) history.push({ type: "prompt_ref_marker", promptRef, timestamp: entry.timestamp });
		return;
	}
	if (entry.customType === PROMPT_ATTACHMENT_CONTEXT_TYPE || entry.customType === PROMPT_ATTACHMENT_REFERENCE_TYPE) {
		const attachments = parsePromptAttachments(entry.details);
		if (attachments) history.push({ type: "prompt_attachments_marker", attachments, timestamp: entry.timestamp });
		return;
	}
	const displayText = entry.display ? contentText(entry.content) : undefined;
	history.push({
		type: "custom_marker",
		customType: entry.customType,
		...(entry.details === undefined ? {} : { details: entry.details }),
		...(displayText ? { displayText } : {}),
		timestamp: entry.timestamp,
	});
}

function contentText(content: unknown): string {
	if (typeof content === "string") return content;
	if (!Array.isArray(content)) return "";
	return content
		.flatMap((part) => (isRecord(part) && part.type === "text" && typeof part.text === "string" ? [part.text] : []))
		.join("");
}

function parsePromptResourceRef(entry: ConversationDocumentCustomMessageEntry): PromptResourceRef | undefined {
	if (isRecord(entry.details) && isRecord(entry.details.promptRef)) {
		const { kind, name } = entry.details.promptRef;
		if (typeof kind === "string" && kind.trim() && typeof name === "string" && name.trim()) {
			return { kind: kind.trim(), name: name.trim() };
		}
	}
	return undefined;
}

function parsePromptAttachments(value: unknown): PromptAttachmentRef[] | undefined {
	if (!isRecord(value) || !Array.isArray(value.attachments)) return undefined;
	const attachments: PromptAttachmentRef[] = [];
	for (const candidate of value.attachments) {
		if (!isRecord(candidate)) continue;
		const { kind, path } = candidate;
		if ((kind === "file" || kind === "directory" || kind === "image") && typeof path === "string" && path.trim()) {
			attachments.push({ kind, path: path.trim() });
		}
	}
	return attachments;
}

function isRecord(value: unknown): value is Record<string, unknown> {
	return typeof value === "object" && value !== null && !Array.isArray(value);
}
