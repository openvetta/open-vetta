import type { ImageContent } from "@vetta/ai";

/** 图片文字识别结果；`text` 可为空串，表示识别成功但没有文字。 */
export type ImageTextRecognition =
	| { readonly kind: "text"; readonly text: string }
	| { readonly kind: "unavailable"; readonly reason: string };

/** 把图片识别为文字的宿主能力；失败以 `unavailable` 返回，只有取消才允许抛出。 */
export interface ImageTextRecognizer {
	recognize(image: ImageContent, signal: AbortSignal): Promise<ImageTextRecognition>;
}
