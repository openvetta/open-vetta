import type { Api, ImageContent, Message, Model } from "@vetta/ai";
import { describe, expect, it, vi } from "vitest";
import {
	createSessionImageInputOverrides,
	ImageTextCache,
	type ImageTextRecognition,
	type ImageTextRecognizer,
	projectImagesToText,
} from "../src/model-context/image-text-recognition.js";
import {
	CodingAgentModelCallMessageFinalizer,
	createCodingAgentImageTextProjection,
} from "../src/model-context/model-call-message-finalizer.js";

const OCR_PREFIX = "[Image converted to text by OCR because the current model cannot view images]\n";

describe("projectImagesToText", () => {
	it("replaces images in user and tool result messages and keeps other content", async () => {
		const recognizer = fakeRecognizer(async (image) => ({ kind: "text", text: `text:${image.data}` }));
		const messages: Message[] = [
			{ ...userImage("a"), content: [{ type: "text", text: "look" }, image("a")] },
			toolImage("b"),
		];

		const projected = await projectImagesToText(messages, recognizer, new ImageTextCache(), signal());

		expect(contentOf(projected[0])).toEqual([
			{ type: "text", text: "look" },
			{ type: "text", text: `${OCR_PREFIX}text:a` },
		]);
		expect(contentOf(projected[1])).toEqual([{ type: "text", text: `${OCR_PREFIX}text:b` }]);
		expect(contentOf(messages[1])[0]?.type).toBe("image");
	});

	it("does not recognize the same image twice across calls", async () => {
		const recognizer = numberedRecognizer();
		const cache = new ImageTextCache();

		await projectImagesToText([userImage("same")], recognizer, cache, signal());
		const second = await projectImagesToText([toolImage("same")], recognizer, cache, signal());

		expect(contentOf(second[0])).toEqual([{ type: "text", text: `${OCR_PREFIX}ocr#1` }]);
	});

	it("shows an empty-result note and caches it", async () => {
		const recognizer = fakeRecognizer(async () => ({ kind: "text", text: "  " }));
		const projected = await projectImagesToText([userImage("blank")], recognizer, new ImageTextCache(), signal());
		expect(contentOf(projected[0])).toEqual([{ type: "text", text: "[Image: OCR found no text]" }]);
	});

	it("turns unavailable and thrown failures into placeholders without retrying the same image", async () => {
		// 只有第一次识别失败；同一张图若再识别一次，就会拿到 "late" 而不是占位说明。
		let attempts = 0;
		const unavailable = fakeRecognizer(async () =>
			++attempts === 1 ? { kind: "unavailable", reason: "engine missing" } : { kind: "text", text: "late" },
		);
		const thrown = fakeRecognizer(async () => {
			throw new Error("boom");
		});
		const cache = new ImageTextCache();

		const first = await projectImagesToText([userImage("x")], unavailable, cache, signal());
		const again = await projectImagesToText([userImage("x")], unavailable, cache, signal());
		const other = await projectImagesToText([userImage("y")], thrown, cache, signal());

		const missing = "[Image omitted: the current model cannot view images and OCR is unavailable (engine missing)]";
		expect(contentOf(first[0])).toEqual([{ type: "text", text: missing }]);
		expect(contentOf(again[0])).toEqual([{ type: "text", text: missing }]);
		expect(contentOf(other[0])).toEqual([
			{ type: "text", text: "[Image omitted: the current model cannot view images and OCR is unavailable (boom)]" },
		]);
	});

	it("recognizes at most 20 new images per call", async () => {
		const recognizer = numberedRecognizer();
		const messages = Array.from({ length: 21 }, (_, index) => userImage(`img-${index}`));

		const projected = await projectImagesToText(messages, recognizer, new ImageTextCache(), signal());

		expect(new Set(projected.slice(0, 20).map((message) => contentOf(message)[0]?.text))).toEqual(
			new Set(Array.from({ length: 20 }, (_, index) => `${OCR_PREFIX}ocr#${index + 1}`)),
		);
		expect(contentOf(projected[20])).toEqual([
			{ type: "text", text: "[Image omitted: too many images to OCR in one request]" },
		]);
	});

	it("rejects with the abort reason instead of producing a placeholder", async () => {
		const controller = new AbortController();
		const recognizer = fakeRecognizer(() => new Promise<ImageTextRecognition>(() => undefined));
		const pending = projectImagesToText([userImage("slow")], recognizer, new ImageTextCache(), controller.signal);

		controller.abort(new Error("stopped"));

		await expect(pending).rejects.toThrow("stopped");
	});

	it("gives up on one hung image after the timeout", async () => {
		vi.useFakeTimers();
		try {
			const recognizer = fakeRecognizer(() => new Promise<ImageTextRecognition>(() => undefined));
			const pending = projectImagesToText([userImage("hung")], recognizer, new ImageTextCache(), signal());
			await vi.advanceTimersByTimeAsync(60_001);
			const projected = await pending;
			expect(contentOf(projected[0])).toEqual([
				{
					type: "text",
					text: "[Image omitted: the current model cannot view images and OCR is unavailable (OCR timed out)]",
				},
			]);
		} finally {
			vi.useRealTimers();
		}
	});
});

describe("ImageTextCache", () => {
	it("evicts the least recently used entry beyond capacity", () => {
		const cache = new ImageTextCache(2);
		cache.set("a", { kind: "text", text: "1" });
		cache.set("b", { kind: "text", text: "2" });
		cache.get("a");
		cache.set("c", { kind: "text", text: "3" });
		expect(cache.get("a")).toEqual({ kind: "text", text: "1" });
		expect(cache.get("b")).toBeUndefined();
	});
});

describe("model call finalizer image projection", () => {
	const textModel = model(["text"]);
	const visionModel = model(["text", "image"]);

	function finalizer(recognizer?: ImageTextRecognizer) {
		return new CodingAgentModelCallMessageFinalizer(
			{ getImageAutoResize: () => false },
			undefined,
			undefined,
			undefined,
			undefined,
			createCodingAgentImageTextProjection(recognizer),
		);
	}

	function run(target: CodingAgentModelCallMessageFinalizer, m: Model<Api>, messages: Message[]) {
		return target.finalize({ sessionId: "s", turnId: "t", messages, modelBinding: { model: m } }, signal());
	}

	it("projects images for a text-only model", async () => {
		const recognizer = fakeRecognizer(async () => ({ kind: "text", text: "hi" }));
		const result = await run(finalizer(recognizer), textModel, [userImage("p")]);
		expect(contentOf(result[0])).toEqual([{ type: "text", text: `${OCR_PREFIX}hi` }]);
	});

	it("uses the OCR-unavailable placeholder without a recognizer", async () => {
		const result = await run(finalizer(), textModel, [userImage("p")]);
		expect(JSON.stringify(result[0])).toContain("OCR is unavailable");
	});

	it("leaves images untouched for a vision model", async () => {
		const recognized: string[] = [];
		const recognizer = fakeRecognizer(async (image) => {
			recognized.push(image.data);
			return { kind: "text", text: "hi" };
		});
		const messages = [userImage("p")];
		const result = await run(finalizer(recognizer), visionModel, messages);
		expect(result[0]).toBe(messages[0]);
		expect(recognized).toEqual([]);
	});

	it("projects for a vision model that the session marked unsupported, including per-turn clones", async () => {
		const recognizer = fakeRecognizer(async () => ({ kind: "text", text: "hi" }));
		const longLived = finalizer(recognizer);
		longLived.imageTextProjection.overrides.markImageInputUnsupported(visionModel);
		const bound = longLived.bindForTurn({ sessionId: "s", operationId: "o", signal: signal() } as never);

		const result = await bound.finalize(
			{ sessionId: "s", turnId: "t", messages: [userImage("p")], modelBinding: { model: visionModel } },
			signal(),
		);

		expect(contentOf(result[0])).toEqual([{ type: "text", text: `${OCR_PREFIX}hi` }]);
		expect(createSessionImageInputOverrides().acceptsImages(visionModel)).toBe(true);
	});
});

function fakeRecognizer(impl: (image: ImageContent) => Promise<ImageTextRecognition>) {
	return { recognize: (image: ImageContent) => impl(image) } satisfies ImageTextRecognizer;
}

/** 第 n 次识别返回 "ocr#n"：结果文字本身就能说明识别了几次、有没有命中缓存。 */
function numberedRecognizer(): ImageTextRecognizer {
	let recognitions = 0;
	return fakeRecognizer(async () => ({ kind: "text", text: `ocr#${++recognitions}` }));
}

function signal(): AbortSignal {
	return new AbortController().signal;
}

function image(data: string): ImageContent {
	return { type: "image", data, mimeType: "image/png" };
}

function userImage(data: string): Extract<Message, { role: "user" }> {
	return { role: "user", content: [image(data)], timestamp: 1 };
}

function toolImage(data: string): Extract<Message, { role: "toolResult" }> {
	return {
		role: "toolResult",
		toolCallId: "call-1",
		toolName: "read",
		content: [image(data)],
		isError: false,
		timestamp: 1,
	};
}

function contentOf(message: Message | undefined): readonly { type: string; text?: string }[] {
	return message && Array.isArray(message.content) ? message.content : [];
}

function model(input: Model<Api>["input"]): Model<Api> {
	return {
		id: "m",
		name: "M",
		api: "openai-responses",
		provider: "p",
		baseUrl: "https://example.test",
		reasoning: false,
		input,
		cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
		contextWindow: 8_000,
		maxTokens: 1_000,
	};
}
