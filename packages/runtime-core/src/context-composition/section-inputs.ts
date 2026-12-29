import { type Message, memoizeByMessage } from "@vetta/ai";
import { countCodePoints } from "./code-points.js";
import type { ContextCompositionSectionInput, ContextSectionSource } from "./contracts.js";

export function instructionSection(input: {
	readonly id: string;
	readonly category?: string;
	readonly source: ContextSectionSource;
	readonly content: string;
}): ContextCompositionSectionInput {
	return { ...input, kind: "instruction" };
}

export function toolSchemaSection(input: {
	readonly name: string;
	readonly description: string;
	readonly inputSchema: Readonly<Record<string, unknown>>;
	readonly category?: string;
	readonly source: ContextSectionSource;
}): ContextCompositionSectionInput {
	return {
		id: `tool:${input.name}`,
		kind: "tool_schema",
		category: input.category,
		source: input.source,
		content: stableJsonStringify({
			name: input.name,
			description: input.description,
			inputSchema: input.inputSchema,
		}),
	};
}

/** Providers bill an image by its pixels, not its base64 length; this matches the compaction estimate. */
export const IMAGE_ATTACHMENT_TOKENS = 1_200;

/**
 * Estimates only what a provider tokenizes: text, thinking, tool calls and results. Usage, details,
 * timestamps and opaque signatures never reach the model, and images carry a fixed cost.
 */
export function messageSection(input: {
	readonly id: string;
	readonly kind: "history" | "runtime_context" | "user_input";
	readonly source: ContextSectionSource;
	readonly message: Message;
}): ContextCompositionSectionInput {
	const { content, characters, imageCount } = readModelVisibleContent(input.message);
	return {
		id: input.id,
		kind: input.kind,
		source: input.source,
		content,
		characters,
		...(imageCount > 0 ? { attachmentTokens: imageCount * IMAGE_ATTACHMENT_TOKENS } : {}),
	};
}

/** 每次模型调用都要逐条报告历史消息；内容没变就不必重新拼接和逐字计数。 */
const readModelVisibleContent = memoizeByMessage((message: Message) => {
	const visible = modelVisibleContent(message);
	return { ...visible, characters: countCodePoints(visible.content) };
});

function modelVisibleContent(message: Message): { readonly content: string; readonly imageCount: number } {
	if (typeof message.content === "string") return { content: message.content, imageCount: 0 };
	let imageCount = 0;
	const parts = message.content.map((block): string => {
		if (block.type === "text") return block.text;
		if (block.type === "thinking") return block.thinking;
		if (block.type === "toolCall") return `${block.name} ${stableJsonStringify(block.arguments)}`;
		imageCount += 1;
		return "";
	});
	return { content: parts.filter(Boolean).join("\n"), imageCount };
}

export function stableJsonStringify(value: unknown): string {
	return JSON.stringify(sortJsonValue(value)) ?? "null";
}

function sortJsonValue(value: unknown): unknown {
	if (Array.isArray(value)) return value.map(sortJsonValue);
	if (typeof value !== "object" || value === null) return value;
	return Object.fromEntries(
		Object.entries(value)
			.sort(([left], [right]) => left.localeCompare(right))
			.map(([key, entry]) => [key, sortJsonValue(entry)]),
	);
}
