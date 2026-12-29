import type { Context, PromptCacheSystemPromptBlockSpan } from "./context.js";
import type { ImageContent, Message, TextContent, ThinkingContent } from "./message.js";
import { memoizeByMessage } from "./message-memo.js";
import type { Tool, ToolCall } from "./tool.js";
import type {
	PromptCacheChangedSegment,
	PromptCacheDefinitionChange,
	PromptCacheDiagnostics,
	PromptCachePrefixStatus,
	PromptCacheSystemPromptBlockFingerprint,
	PromptCacheToolFingerprint,
} from "./usage.js";

const HASH_VERSION = "pc1";

/**
 * Computes privacy-safe, provider-neutral prefix fingerprints.
 *
 * Provider adapters may omit timestamps, usage, details, and other local
 * bookkeeping fields. The canonical projection mirrors that contract so the
 * diagnostic answers "did the provider-facing prefix change?", not merely
 * "did an internal message object change?".
 */
export function createPromptCacheDiagnostics(context: Context): PromptCacheDiagnostics {
	const systemPrompt = context.systemPrompt ?? "";
	const stableLength = normalizeStableLength(context.systemPromptStableLength, systemPrompt.length);
	const stableSystemPrompt = systemPrompt.slice(0, stableLength);
	const volatileSystemPrompt = systemPrompt.slice(stableLength);
	const previous = findPreviousDiagnostics(context.messages);
	const messageCount = context.messages.length;
	const historyCount = Math.max(0, messageCount - 1);
	const previousCount = previous?.requestMessageCount;
	// 历史、整段请求与上次请求前缀的哈希都是同一个数组序列化的前缀，一遍流式哈希即可得到。
	const prefixHashes = fingerprintMessagePrefixes(context.messages, [
		historyCount,
		messageCount,
		...(previousCount !== undefined && previousCount <= messageCount ? [previousCount] : []),
	]);
	const tools = (context.tools ?? []).map(fingerprintTool);
	const systemPromptBlocks = fingerprintSystemPromptBlocks(systemPrompt, context.promptCacheSystemPromptBlocks);
	const toolDefinitions = tools.map<PromptCacheToolFingerprint>(({ name, hash }) => ({ name, hash }));

	const stableSystemPromptHash = fingerprint(stableSystemPrompt);
	const volatileSystemPromptHash = fingerprint(volatileSystemPrompt);
	const toolsHash = `${HASH_VERSION}:${fnv1a(`[${tools.map(({ serialized }) => serialized).join(",")}]`)}`;
	const historyPrefixHash = prefixHashes.get(historyCount) as string;
	const requestMessagesHash = prefixHashes.get(messageCount) as string;
	const cachePrefixHash = fingerprint({
		stableSystemPromptHash,
		toolsHash,
		historyPrefixHash,
	});
	const comparison = compareWithPrevious({
		previous,
		stableSystemPromptHash,
		stableSystemPromptLength: stableSystemPrompt.length,
		volatileSystemPromptHash,
		volatileSystemPromptLength: volatileSystemPrompt.length,
		toolsHash,
		systemPromptBlocks,
		toolDefinitions,
		previousPrefixHash: previousCount === undefined ? undefined : prefixHashes.get(previousCount),
	});

	return {
		cachePrefixHash,
		stableSystemPromptHash,
		volatileSystemPromptHash,
		toolsHash,
		historyPrefixHash,
		requestMessagesHash,
		requestMessageCount: messageCount,
		prefixStatus: comparison.status,
		changedSegments: comparison.changedSegments,
		...(systemPromptBlocks ? { systemPromptBlocks } : {}),
		toolDefinitions,
		changedSystemPromptBlocks: comparison.changedSystemPromptBlocks,
		changedTools: comparison.changedTools,
		stableSystemPromptLength: stableSystemPrompt.length,
		volatileSystemPromptLength: volatileSystemPrompt.length,
		historyPrefixMessages: historyCount,
		toolCount: tools.length,
	};
}

interface PreviousComparisonInput {
	readonly previous: PromptCacheDiagnostics | undefined;
	readonly stableSystemPromptHash: string;
	readonly stableSystemPromptLength: number;
	readonly volatileSystemPromptHash: string;
	readonly volatileSystemPromptLength: number;
	readonly toolsHash: string;
	readonly systemPromptBlocks: readonly PromptCacheSystemPromptBlockFingerprint[] | undefined;
	readonly toolDefinitions: readonly PromptCacheToolFingerprint[];
	/** 本次请求前 previous.requestMessageCount 条消息的哈希；条数超出本次请求时为 undefined。 */
	readonly previousPrefixHash: string | undefined;
}

function compareWithPrevious(input: PreviousComparisonInput): {
	status: PromptCachePrefixStatus;
	changedSegments: PromptCacheChangedSegment[];
	changedSystemPromptBlocks: PromptCacheDefinitionChange[];
	changedTools: PromptCacheDefinitionChange[];
} {
	if (!input.previous) {
		return { status: "initial", changedSegments: [], changedSystemPromptBlocks: [], changedTools: [] };
	}
	const previous = input.previous;
	if (previous.requestMessagesHash === undefined || previous.requestMessageCount === undefined) {
		return { status: "unknown", changedSegments: [], changedSystemPromptBlocks: [], changedTools: [] };
	}

	const changedSegments: PromptCacheChangedSegment[] = [];
	if (
		previous.stableSystemPromptHash !== input.stableSystemPromptHash ||
		previous.stableSystemPromptLength !== input.stableSystemPromptLength
	) {
		changedSegments.push("stable-system");
	}
	if (
		previous.volatileSystemPromptHash !== input.volatileSystemPromptHash ||
		previous.volatileSystemPromptLength !== input.volatileSystemPromptLength
	) {
		changedSegments.push("volatile-system");
	}
	if (previous.toolsHash !== input.toolsHash) changedSegments.push("tools");

	const previousMessagesRemainPrefix =
		input.previousPrefixHash !== undefined && input.previousPrefixHash === previous.requestMessagesHash;
	if (!previousMessagesRemainPrefix) changedSegments.push("messages");

	const stablePrefixChanged = changedSegments.some((segment) => segment !== "volatile-system");
	return {
		status: stablePrefixChanged ? "changed" : "extended",
		changedSegments,
		changedSystemPromptBlocks:
			previous.systemPromptBlocks && input.systemPromptBlocks
				? compareNamedFingerprints(previous.systemPromptBlocks, input.systemPromptBlocks, (item) => item.id)
				: [],
		changedTools: previous.toolDefinitions
			? compareNamedFingerprints(previous.toolDefinitions, input.toolDefinitions, (item) => item.name)
			: [],
	};
}

function fingerprintSystemPromptBlocks(
	systemPrompt: string,
	spans: readonly PromptCacheSystemPromptBlockSpan[] | undefined,
): PromptCacheSystemPromptBlockFingerprint[] | undefined {
	if (!spans) return undefined;
	const ids = new Set<string>();
	let previousEnd = 0;
	const result: PromptCacheSystemPromptBlockFingerprint[] = [];
	for (const span of spans) {
		const end = span.start + span.length;
		if (
			!span.id ||
			ids.has(span.id) ||
			!Number.isInteger(span.start) ||
			!Number.isInteger(span.length) ||
			span.start < previousEnd ||
			span.length < 0 ||
			end > systemPrompt.length
		) {
			return undefined;
		}
		ids.add(span.id);
		previousEnd = end;
		result.push({
			id: span.id,
			hash: fingerprint(systemPrompt.slice(span.start, end)),
			charCount: span.length,
			cacheability: span.cacheability,
		});
	}
	return result;
}

function compareNamedFingerprints<T extends object>(
	previous: readonly T[],
	current: readonly T[],
	readId: (item: T) => string,
): PromptCacheDefinitionChange[] {
	const previousById = new Map(previous.map((item, index) => [readId(item), { item, index }]));
	const currentIds = new Set(current.map(readId));
	const changes: PromptCacheDefinitionChange[] = [];
	for (const [index, item] of current.entries()) {
		const id = readId(item);
		const prior = previousById.get(id);
		if (!prior) {
			changes.push({ id, change: "added" });
			continue;
		}
		if (stableSerialize(prior.item) !== stableSerialize(item)) {
			changes.push({ id, change: "changed" });
		} else if (prior.index !== index) {
			changes.push({ id, change: "reordered" });
		}
	}
	for (const item of previous) {
		const id = readId(item);
		if (!currentIds.has(id)) changes.push({ id, change: "removed" });
	}
	return changes;
}

function findPreviousDiagnostics(messages: readonly Message[]): PromptCacheDiagnostics | undefined {
	for (let index = messages.length - 1; index >= 0; index--) {
		const message = messages[index];
		if (message?.role === "assistant" && message.usage.promptCache) return message.usage.promptCache;
	}
	return undefined;
}

function normalizeStableLength(value: number | undefined, promptLength: number): number {
	if (value === undefined) return promptLength;
	if (!Number.isFinite(value)) return 0;
	return Math.min(promptLength, Math.max(0, Math.trunc(value)));
}

function canonicalizeMessage(message: Message): unknown {
	switch (message.role) {
		case "user":
			return { role: message.role, content: canonicalizeContent(message.content) };
		case "assistant":
			return { role: message.role, content: canonicalizeContent(message.content) };
		case "toolResult":
			return {
				role: message.role,
				toolCallId: message.toolCallId,
				toolName: message.toolName,
				content: canonicalizeContent(message.content),
				isError: message.isError,
			};
	}
}

function canonicalizeContent(
	content: string | readonly (TextContent | ThinkingContent | ImageContent | ToolCall)[],
): unknown {
	if (typeof content === "string") return content;
	return content.map((item) =>
		item.type === "image"
			? {
					type: item.type,
					mimeType: item.mimeType,
					dataLength: item.data.length,
					dataHash: fingerprintImageData(item.data),
				}
			: item,
	);
}

interface ToolFingerprint {
	readonly name: string;
	readonly description: string;
	readonly serialized: string;
	readonly hash: string;
}

/** 工具的参数 Schema 在会话里是同一个对象，不必每次模型调用都重新排序、序列化。 */
const toolFingerprints = new WeakMap<object, ToolFingerprint>();

function fingerprintTool(tool: Tool): ToolFingerprint {
	const known = toolFingerprints.get(tool.parameters);
	if (known && known.name === tool.name && known.description === tool.description) return known;
	const serialized = stableSerialize({
		name: tool.name,
		description: tool.description,
		parameters: tool.parameters,
	});
	const result: ToolFingerprint = {
		name: tool.name,
		description: tool.description,
		serialized,
		hash: `${HASH_VERSION}:${fnv1a(serialized)}`,
	};
	toolFingerprints.set(tool.parameters, result);
	return result;
}

function fingerprint(value: unknown): string {
	return `${HASH_VERSION}:${fnv1a(stableSerialize(value))}`;
}

function stableSerialize(value: unknown): string {
	if (value === undefined) return "undefined";
	if (value === null || typeof value !== "object") return JSON.stringify(value) ?? "undefined";
	if (Array.isArray(value)) return `[${value.map(stableSerialize).join(",")}]`;
	const entries = Object.entries(value as Record<string, unknown>)
		.sort(([left], [right]) => left.localeCompare(right))
		.map(([key, entry]) => `${JSON.stringify(key)}:${stableSerialize(entry)}`);
	return `{${entries.join(",")}}`;
}

function fnv1a(value: string): string {
	return new Fnv1aStream().update(value).digest();
}

interface HashState {
	readonly first: number;
	readonly second: number;
}

/** 一条消息接在某个哈希状态之后得到的新状态。 */
interface MessageHashStep {
	readonly before: HashState;
	readonly after: HashState;
}

const hashMessageAfter = memoizeByMessage(
	(message: Message, before: HashState): MessageHashStep => {
		const stream = new Fnv1aStream(before.first, before.second);
		return { before, after: stream.update(stableSerialize(canonicalizeMessage(message))).read() };
	},
	(step, before) => step.before.first === before.first && step.before.second === before.second,
);

/**
 * 与 stableSerialize(消息数组前 count 项) 再 fingerprint 的结果逐位一致，在各个 count 处取快照。
 *
 * 一轮里每次模型调用都带着同一段历史，只在末尾多几条。FNV 是逐字符递推的，所以按消息记住
 * 「进入时的状态 → 离开时的状态」：前缀没变时直接续算，只有新消息需要序列化和哈希。
 */
function fingerprintMessagePrefixes(messages: readonly Message[], counts: readonly number[]): Map<number, string> {
	const wanted = new Set(counts);
	const result = new Map<number, string>();
	const stream = new Fnv1aStream().update("[");
	const snapshot = (count: number) => {
		if (wanted.has(count)) result.set(count, `${HASH_VERSION}:${stream.clone().update("]").digest()}`);
	};
	snapshot(0);
	for (const [index, message] of messages.entries()) {
		if (index > 0) stream.update(",");
		stream.restore(hashMessageAfter(message, stream.read()).after);
		snapshot(index + 1);
	}
	return result;
}

/** 两个种子并行的 FNV-1a，可分段喂入；分段结果与对拼接后的整串一次计算相同。 */
class Fnv1aStream {
	constructor(
		private first = 0x811c9dc5,
		private second = 0x9e3779b9,
	) {}

	update(value: string): this {
		let first = this.first;
		let second = this.second;
		for (let index = 0; index < value.length; index++) {
			const code = value.charCodeAt(index);
			first = Math.imul(first ^ code, 0x01000193);
			second = Math.imul(second ^ code, 0x01000193);
		}
		this.first = first;
		this.second = second;
		return this;
	}

	read(): HashState {
		return { first: this.first, second: this.second };
	}

	restore(state: HashState): void {
		this.first = state.first;
		this.second = state.second;
	}

	clone(): Fnv1aStream {
		return new Fnv1aStream(this.first, this.second);
	}

	digest(): string {
		return `${toHex32(this.first)}${toHex32(this.second)}`;
	}
}

function toHex32(hash: number): string {
	return (hash >>> 0).toString(16).padStart(8, "0");
}

const MAX_REMEMBERED_IMAGE_HASHES = 64;
const imageHashes = new Map<string, string>();

/** 图片 base64 动辄数 MB，同一张图在一轮的每次模型调用里都会出现；按内容记住它的指纹。 */
function fingerprintImageData(data: string): string {
	const known = imageHashes.get(data);
	if (known !== undefined) return known;
	const hash = fingerprint(data);
	imageHashes.set(data, hash);
	if (imageHashes.size > MAX_REMEMBERED_IMAGE_HASHES) {
		imageHashes.delete(imageHashes.keys().next().value as string);
	}
	return hash;
}
