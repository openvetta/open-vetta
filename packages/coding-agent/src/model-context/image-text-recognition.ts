import { createHash } from "node:crypto";
import type { Api, ImageContent, Message, Model, TextContent } from "@vetta/ai";
import type { AsyncExecutionGate, ImageTextRecognition, ImageTextRecognizer } from "@vetta/runtime-tools";

export type { ImageTextRecognition, ImageTextRecognizer };

const MAX_NEW_RECOGNITIONS_PER_CALL = 20;
const RECOGNITION_TIMEOUT_MS = 60_000;
const CACHE_CAPACITY = 256;

/** 会话级：记录"配置声称收图、实际被服务端拒绝"的模型。 */
export interface SessionImageInputOverrides {
	markImageInputUnsupported(model: Model<Api>): void;
	acceptsImages(model: Model<Api>): boolean;
}

export function createSessionImageInputOverrides(): SessionImageInputOverrides {
	const unsupported = new Set<string>();
	const keyOf = (model: Model<Api>): string => `${model.provider}\0${model.id}`;
	return {
		markImageInputUnsupported: (model) => {
			unsupported.add(keyOf(model));
		},
		acceptsImages: (model) => model.input.includes("image") && !unsupported.has(keyOf(model)),
	};
}

/** 以图片内容哈希为键的识别结果缓存，失败也缓存：同一张图在会话内只识别一次，避免每次模型调用都重新等待超时。LRU 淘汰。 */
export class ImageTextCache {
	private readonly entries = new Map<string, ImageTextRecognition>();

	constructor(private readonly capacity = CACHE_CAPACITY) {}

	get(key: string): ImageTextRecognition | undefined {
		const recognition = this.entries.get(key);
		if (recognition === undefined) return undefined;
		this.entries.delete(key);
		this.entries.set(key, recognition);
		return recognition;
	}

	set(key: string, recognition: ImageTextRecognition): void {
		this.entries.delete(key);
		this.entries.set(key, recognition);
		if (this.entries.size > this.capacity) {
			const oldest = this.entries.keys().next();
			if (!oldest.done) this.entries.delete(oldest.value);
		}
	}
}

/** 没有注入识别器时使用：行为不比直接省略图片更差。 */
export const UNAVAILABLE_IMAGE_TEXT_RECOGNIZER: ImageTextRecognizer = {
	async recognize(_image, signal) {
		signal.throwIfAborted();
		return { kind: "unavailable", reason: "OCR is unavailable" };
	},
};

/** 用 Coding Agent 的 OCR 并发闸门限制识别器同时执行的识别数。 */
export function gateImageTextRecognizer(
	recognizer: ImageTextRecognizer,
	gate: AsyncExecutionGate,
): ImageTextRecognizer {
	return { recognize: (image, signal) => gate.run(() => recognizer.recognize(image, signal)) };
}

/** 把 user 与 toolResult 消息里的图片替换为 OCR 文字，不修改入参。取消会向外抛出，其余失败变为占位文字。 */
export async function projectImagesToText(
	messages: readonly Message[],
	recognizer: ImageTextRecognizer,
	cache: ImageTextCache,
	signal: AbortSignal,
): Promise<Message[]> {
	signal.throwIfAborted();
	const texts = new Map<string, string>();
	const pending = new Map<string, ImageContent>();
	for (const image of collectImages(messages)) {
		const key = hashImage(image);
		if (texts.has(key) || pending.has(key)) continue;
		const cached = cache.get(key);
		if (cached !== undefined) {
			texts.set(key, formatRecognition(cached));
		} else if (pending.size < MAX_NEW_RECOGNITIONS_PER_CALL) {
			pending.set(key, image);
		} else {
			texts.set(key, "[Image omitted: too many images to OCR in one request]");
		}
	}
	await Promise.all(
		[...pending].map(async ([key, image]) => {
			const recognition = await recognizeWithLimits(recognizer, image, signal);
			cache.set(key, recognition);
			texts.set(key, formatRecognition(recognition));
		}),
	);
	signal.throwIfAborted();
	return messages.map((message) => replaceImages(message, texts));
}

function* collectImages(messages: readonly Message[]): Generator<ImageContent> {
	for (const message of messages) {
		if (message.role !== "user" && message.role !== "toolResult") continue;
		if (!Array.isArray(message.content)) continue;
		for (const item of message.content) if (item.type === "image") yield item;
	}
}

function replaceImages(message: Message, texts: ReadonlyMap<string, string>): Message {
	if (message.role !== "user" && message.role !== "toolResult") return message;
	if (!Array.isArray(message.content) || !message.content.some((item) => item.type === "image")) return message;
	const content = message.content.map((item): TextContent | Exclude<typeof item, ImageContent> =>
		item.type === "image" ? { type: "text", text: texts.get(hashImage(item)) ?? "" } : item,
	);
	return { ...message, content } as Message;
}

function hashImage(image: ImageContent): string {
	return createHash("sha256").update(image.data).digest("hex");
}

function formatRecognition(recognition: ImageTextRecognition): string {
	if (recognition.kind === "unavailable") {
		return `[Image omitted: the current model cannot view images and OCR is unavailable (${recognition.reason})]`;
	}
	if (recognition.text.trim().length === 0) return "[Image: OCR found no text]";
	return `[Image converted to text by OCR because the current model cannot view images]\n${recognition.text}`;
}

async function recognizeWithLimits(
	recognizer: ImageTextRecognizer,
	image: ImageContent,
	signal: AbortSignal,
): Promise<ImageTextRecognition> {
	const timeoutController = new AbortController();
	const timer = setTimeout(() => timeoutController.abort(new Error("OCR timed out")), RECOGNITION_TIMEOUT_MS);
	const combined = AbortSignal.any([signal, timeoutController.signal]);
	const aborted = new Promise<never>((_, reject) => {
		const fail = (): void => reject(combined.reason);
		if (combined.aborted) fail();
		else combined.addEventListener("abort", fail, { once: true });
	});
	aborted.catch(() => undefined);
	try {
		return await Promise.race([recognizer.recognize(image, combined), aborted]);
	} catch (error) {
		signal.throwIfAborted();
		const reason = timeoutController.signal.aborted
			? "OCR timed out"
			: error instanceof Error
				? error.message
				: String(error);
		return { kind: "unavailable", reason };
	} finally {
		clearTimeout(timer);
	}
}
