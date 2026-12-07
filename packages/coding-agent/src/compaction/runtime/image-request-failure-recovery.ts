import { isImageInputRejection, type Message } from "@vetta/ai";
import { projectImagesToText } from "../../model-context/image-text-recognition.js";
import type { CodingAgentImageTextProjection } from "../../model-context/model-call-message-finalizer.js";
import type {
	CodingAgentModelCallFailureRecovery,
	CodingAgentModelCallFailureRecoveryInput,
	CodingAgentModelCallFailureRecoveryResult,
} from "../../runtime-contracts/index.js";

export const IMAGE_RETRY_OMITTED_PLACEHOLDER = "[image omitted after the model rejected the image request]";

const IMAGE_REQUEST_FAILURE_PATTERN =
	/\b413\b|request entity too large|payload too large|invalid.{0,40}image|image.{0,40}(invalid|too large|unsupported|decode|dimension|format)/i;

/**
 * 图片请求失败的一次性恢复。服务端拒绝图片输入（模型配置声称收图、实际不收）时，
 * 记住该模型本会话不收图并把图片改为文字识别后重试；坏图或体积问题则省略图片重试。
 */
export class CodingAgentImageRequestFailureRecovery implements CodingAgentModelCallFailureRecovery {
	constructor(private readonly imageTextProjection?: CodingAgentImageTextProjection) {}

	async recover(
		input: CodingAgentModelCallFailureRecoveryInput,
		signal: AbortSignal,
	): Promise<CodingAgentModelCallFailureRecoveryResult | undefined> {
		signal.throwIfAborted();
		if (input.recoveryAttempt !== 0) return undefined;
		const errorMessage = input.assistantMessage.errorMessage;
		const rejected = await this.recoverImageInputRejection(input, signal);
		if (rejected) return rejected;
		if (
			input.assistantMessage.stopReason !== "error" ||
			!errorMessage ||
			!IMAGE_REQUEST_FAILURE_PATTERN.test(errorMessage)
		) {
			return undefined;
		}
		const messages = removeRejectedAssistant(input.messages, input.assistantMessage);
		const stripped = stripModelInputImages(messages);
		return stripped.changed ? { messages: stripped.messages } : undefined;
	}

	private async recoverImageInputRejection(
		input: CodingAgentModelCallFailureRecoveryInput,
		signal: AbortSignal,
	): Promise<CodingAgentModelCallFailureRecoveryResult | undefined> {
		const projection = this.imageTextProjection;
		const { model, assistantMessage } = input;
		if (!projection || !model || assistantMessage.stopReason !== "error" || !assistantMessage.errorMessage) {
			return undefined;
		}
		// 已经按"不收图"投影过的模型不会再带图片，命中说明不是这种情况。
		if (!projection.overrides.acceptsImages(model)) return undefined;
		const messages = removeRejectedAssistant(input.messages, assistantMessage);
		const failure = assistantMessage.failure;
		const rejection = isImageInputRejection({
			message: [assistantMessage.errorMessage, failure?.responseBodyPreview].filter(Boolean).join("\n"),
			statusCode: failure?.statusCode,
			requestHadImages: hasModelInputImages(messages),
		});
		if (!rejection) return undefined;
		projection.overrides.markImageInputUnsupported(model);
		const projected = await projectImagesToText(messages, projection.recognizer, projection.cache, signal);
		return {
			messages: projected,
			notice: { code: "model-image-input-unsupported", provider: model.provider, modelId: model.id },
		};
	}
}

export function stripModelInputImages(messages: readonly Message[]): {
	readonly messages: readonly Message[];
	readonly changed: boolean;
} {
	let changed = false;
	const projected = messages.map((message) => {
		if (message.role !== "user" && message.role !== "toolResult") return message;
		if (!Array.isArray(message.content) || !message.content.some((item) => item.type === "image")) return message;
		changed = true;
		return {
			...message,
			content: message.content.flatMap((item) =>
				item.type === "image" ? [{ type: "text" as const, text: IMAGE_RETRY_OMITTED_PLACEHOLDER }] : [item],
			),
		};
	});
	return { messages: changed ? projected : messages, changed };
}

function hasModelInputImages(messages: readonly Message[]): boolean {
	return messages.some(
		(message) =>
			(message.role === "user" || message.role === "toolResult") &&
			Array.isArray(message.content) &&
			message.content.some((item) => item.type === "image"),
	);
}

export function hasImageRetryPlaceholder(messages: readonly Message[]): boolean {
	return messages.some(
		(message) =>
			Array.isArray(message.content) &&
			message.content.some((item) => item.type === "text" && item.text === IMAGE_RETRY_OMITTED_PLACEHOLDER),
	);
}

function removeRejectedAssistant(
	messages: readonly Message[],
	assistantMessage: CodingAgentModelCallFailureRecoveryInput["assistantMessage"],
): readonly Message[] {
	return messages.filter((message) => message !== assistantMessage);
}
