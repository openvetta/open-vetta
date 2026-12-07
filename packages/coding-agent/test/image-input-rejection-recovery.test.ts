import {
	AIError,
	type Api,
	type AssistantMessage,
	getAIErrorDetails,
	type ImageContent,
	type Message,
	type Model,
} from "@vetta/ai";
import type { ContextPreparationInput, RuntimeSessionObservationEvent } from "@vetta/runtime-core/kernel";
import { describe, expect, it } from "vitest";
import { CodingAgentImageRequestFailureRecovery } from "../src/compaction/runtime/image-request-failure-recovery.js";
import { DefaultCodingAgentContextRuntime } from "../src/compaction/runtime/index.js";
import type { ImageTextRecognizer } from "../src/model-context/image-text-recognition.js";
import {
	CodingAgentModelCallMessageFinalizer,
	createCodingAgentImageTextProjection,
} from "../src/model-context/model-call-message-finalizer.js";

const OCR_PREFIX = "[Image converted to text by OCR because the current model cannot view images]\n";

const visionModel: Model<Api> = {
	id: "small-vl",
	name: "Small VL",
	api: "openai-completions",
	provider: "private-llm",
	baseUrl: "https://llm.test/v1",
	reasoning: false,
	input: ["text", "image"],
	cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
	contextWindow: 100_000,
	maxTokens: 1_000,
};

// 这些措辞是各类 OpenAI 兼容服务常见表述的代表样本，并非从真实服务抓取的原文。
const REJECTION = { message: "400 image input is not supported", statusCode: 400 };

describe("image input rejection recovery", () => {
	it("marks the model, replaces images with OCR text and retries", async () => {
		const { recovery, projection } = setup();
		const error = failed(REJECTION);

		const result = await recovery.recover(
			{
				messages: [userImage("pic"), error],
				assistantMessage: error,
				recoveryAttempt: 0,
				model: visionModel,
			},
			signal(),
		);

		expect(projection.overrides.acceptsImages(visionModel)).toBe(false);
		expect(result?.notice).toEqual({
			code: "model-image-input-unsupported",
			provider: "private-llm",
			modelId: "small-vl",
		});
		expect(result?.messages).toHaveLength(1);
		expect(content(result?.messages[0])).toEqual([{ type: "text", text: `${OCR_PREFIX}text:pic#1` }]);
	});

	it("keeps omitting images for a bad-image error without marking the model", async () => {
		const { recovery, projection } = setup();
		const error = failed({ message: "400 invalid image data", statusCode: 400 });

		const result = await recovery.recover(
			{ messages: [userImage("pic"), error], assistantMessage: error, recoveryAttempt: 0, model: visionModel },
			signal(),
		);

		expect(projection.overrides.acceptsImages(visionModel)).toBe(true);
		expect(result?.notice).toBeUndefined();
		expect(JSON.stringify(result?.messages)).toContain("image omitted after the model rejected");
	});

	it("does not treat a request without images as a rejection", async () => {
		const { recovery, projection } = setup();
		const error = failed(REJECTION);

		const result = await recovery.recover(
			{
				messages: [{ role: "user", content: "hi", timestamp: 1 }, error],
				assistantMessage: error,
				recoveryAttempt: 0,
				model: visionModel,
			},
			signal(),
		);

		expect(result).toBeUndefined();
		expect(projection.overrides.acceptsImages(visionModel)).toBe(true);
	});

	it("does not recover a second failure", async () => {
		const { recovery } = setup();
		const error = failed(REJECTION);

		const result = await recovery.recover(
			{ messages: [userImage("pic"), error], assistantMessage: error, recoveryAttempt: 1, model: visionModel },
			signal(),
		);

		expect(result).toBeUndefined();
	});

	it("stops sending images to the model on later calls once marked", async () => {
		const { recovery, projection } = setup();
		const error = failed(REJECTION);
		await recovery.recover(
			{ messages: [userImage("pic"), error], assistantMessage: error, recoveryAttempt: 0, model: visionModel },
			signal(),
		);
		const finalizer = new CodingAgentModelCallMessageFinalizer(
			undefined,
			undefined,
			undefined,
			undefined,
			undefined,
			projection,
		);

		const finalized = await finalizer.finalize(
			{ sessionId: "s", turnId: "t", messages: [userImage("pic")], modelBinding: { model: visionModel } },
			signal(),
		);

		// #1 说明后续调用复用了恢复时识别出的文字，没有再识别一次。
		expect(content(finalized[0])).toEqual([{ type: "text", text: `${OCR_PREFIX}text:pic#1` }]);
	});

	it("reports the notice once through the context runtime and never loops", async () => {
		const { projection } = setup();
		const runtime = new DefaultCodingAgentContextRuntime({
			hookRuntime: {} as never,
			resolveApiKey: () => "key",
			imageTextProjection: projection,
		});
		const observations: RuntimeSessionObservationEvent[] = [];
		const error = failed(REJECTION);
		const input = (recoveryAttempt: number): ContextPreparationInput =>
			({
				sessionId: "s",
				turnId: "t",
				historyMessages: [],
				messages: [userImage("pic"), error],
				tokenBudget: visionModel.contextWindow,
				reservedOutputTokens: 0,
				modelBinding: { model: visionModel },
				reportObservation: async (observation: RuntimeSessionObservationEvent) => {
					observations.push(observation);
				},
				reason: "assistant_error",
				triggeringAssistantMessage: error,
				recoveryAttempt,
			}) as never;

		const first = await runtime.prepare(input(0), signal());
		const second = await runtime.prepare(input(1), signal());

		expect(first.retry).toBe(true);
		expect(second.retry).toBeFalsy();
		expect(observations).toEqual([
			{
				type: "session.notice",
				source: "agent",
				code: "model-image-input-unsupported",
				provider: "private-llm",
				modelId: "small-vl",
			},
		]);
	});

	it("uses the structured status and body preview of the failure", async () => {
		const { recovery } = setup();
		const error = {
			...failed({ message: "Bad Request", statusCode: 400 }),
			errorMessage: "Bad Request",
			failure: getAIErrorDetails(
				new AIError("AI_INVALID_REQUEST", "Bad Request", {
					statusCode: 400,
					retryable: false,
					responseBodyPreview: '{"error":{"message":"unknown variant `image_url`, expected `text`"}}',
				}),
			),
		};

		const result = await recovery.recover(
			{ messages: [userImage("pic"), error], assistantMessage: error, recoveryAttempt: 0, model: visionModel },
			signal(),
		);

		expect(result?.notice?.code).toBe("model-image-input-unsupported");
	});
});

function setup() {
	// 识别结果带上第几次识别，结果文字本身就能说明有没有重复识别。
	let recognitions = 0;
	const recognizer = {
		recognize: async (image: ImageContent) => ({
			kind: "text" as const,
			text: `text:${image.data}#${++recognitions}`,
		}),
	} satisfies ImageTextRecognizer;
	const projection = createCodingAgentImageTextProjection(recognizer);
	return { projection, recovery: new CodingAgentImageRequestFailureRecovery(projection) };
}

function failed(input: { message: string; statusCode?: number }): AssistantMessage {
	return {
		role: "assistant",
		content: [],
		api: visionModel.api,
		provider: visionModel.provider,
		model: visionModel.id,
		usage: {
			input: 0,
			output: 0,
			cacheRead: 0,
			cacheWrite: 0,
			totalTokens: 0,
			cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 },
		},
		stopReason: "error",
		errorMessage: input.message,
		...(input.statusCode === undefined
			? {}
			: {
					failure: {
						code: "AI_INVALID_REQUEST",
						message: input.message,
						retryable: false,
						statusCode: input.statusCode,
					},
				}),
		timestamp: 2,
	};
}

function userImage(data: string): Extract<Message, { role: "user" }> {
	return { role: "user", content: [{ type: "image", data, mimeType: "image/png" }], timestamp: 1 };
}

function content(message: Message | undefined) {
	return message && Array.isArray(message.content) ? message.content : undefined;
}

function signal(): AbortSignal {
	return new AbortController().signal;
}
