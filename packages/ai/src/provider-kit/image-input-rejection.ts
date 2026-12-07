export interface ImageInputRejectionInput {
	/** 提供方返回的错误文本；响应体预览可一并拼在后面。 */
	readonly message: string;
	/** 状态码未知时（例如错误已被压成消息）仅靠措辞判断。 */
	readonly statusCode?: number;
	/** 被拒绝的那次请求是否带了图片。没带图片的请求不可能是"拒图"。 */
	readonly requestHadImages: boolean;
}

const REJECTION_STATUS_CODES: ReadonlySet<number> = new Set([400, 415, 422]);

/** 坏图或体积问题：模型本身收图，只是这张图不行，由"省略图片重试"处理。 */
const BAD_IMAGE_PATTERN =
	/invalid.{0,30}image|image.{0,40}(too large|too big|invalid|corrupt|decode|dimension|format|exceeds)|unsupported image (format|type)|payload too large|entity too large|rate.?limit|context (length|window)/i;

/** OpenAI 兼容服务、llama.cpp 等对"模型不收图片"的常见措辞。 */
const IMAGE_INPUT_REJECTION_PATTERNS: readonly RegExp[] = [
	/(does not|doesn't|do not|don't|cannot|can't) (support|accept) (the )?(image|vision|multimodal|multi-modal)/i,
	/\bimage(?:[_ ]url)?(?: input)?s?\b.{0,30}\b(?:is|are) (?:not supported|only supported|unsupported)/i,
	/vision (?:is )?(?:not supported|unsupported)/i,
	/unknown variant [`'"]?image_url/i,
	/\bnot (?:a )?(?:multimodal|multi-modal)\b/i,
	/at most 0 images?/i,
	/only text (?:content|input)s? (?:is|are) supported/i,
	/\bmmproj\b/i,
];

/**
 * 判断一次失败是否是"服务端拒绝图片输入"，即模型配置声称收图、实际不收。
 * 规则保守：请求必须带图片，状态码必须是 400/415/422（或未知），措辞必须命中已知样式，
 * 并排除坏图、体积、限流、上下文溢出这类图片本身的问题。
 */
export function isImageInputRejection(input: ImageInputRejectionInput): boolean {
	if (!input.requestHadImages) return false;
	if (input.statusCode !== undefined && !REJECTION_STATUS_CODES.has(input.statusCode)) return false;
	if (BAD_IMAGE_PATTERN.test(input.message)) return false;
	return IMAGE_INPUT_REJECTION_PATTERNS.some((pattern) => pattern.test(input.message));
}
