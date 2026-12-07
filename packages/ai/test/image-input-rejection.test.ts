import { describe, expect, it } from "vitest";
import { isImageInputRejection } from "../src/provider-kit/index.js";

// 这些措辞是各类 OpenAI 兼容服务常见表述的代表样本，并非从真实服务抓取的原文。
describe("isImageInputRejection", () => {
	it.each([
		"This model does not support image input",
		"image input is not supported",
		"image_url is only supported by certain models.",
		"Invalid content type. image_url is only supported by certain models.",
		"unknown variant `image_url`, expected `text`",
		"Model is not a multimodal model",
		"At most 0 image(s) may be provided in one request.",
		"Model does not support images",
		"vision is not supported by this model",
		"Only text content is supported",
		"image input is not supported - hint: you may need to provide the mmproj",
	])("recognizes %j on a request that carried images", (message) => {
		expect(isImageInputRejection({ message, statusCode: 400, requestHadImages: true })).toBe(true);
		expect(isImageInputRejection({ message, requestHadImages: true })).toBe(true);
	});

	it.each([415, 422])("accepts status %i", (statusCode) => {
		expect(isImageInputRejection({ message: "does not support image", statusCode, requestHadImages: true })).toBe(
			true,
		);
	});

	it("never classifies a request without images as an image rejection", () => {
		expect(
			isImageInputRejection({ message: "Model does not support images", statusCode: 400, requestHadImages: false }),
		).toBe(false);
	});

	it.each([413, 429, 500, 404])("rejects status %i even with a matching phrase", (statusCode) => {
		expect(
			isImageInputRejection({ message: "Model does not support images", statusCode, requestHadImages: true }),
		).toBe(false);
	});

	it.each([
		"Request entity too large",
		"payload too large",
		"invalid image data",
		"Invalid base64 image_url",
		"image too large: max 5MB",
		"unsupported image format: bmp",
		"Rate limit reached for requests",
		"This model's maximum context length is 8192 tokens",
		"messages: field required",
	])("keeps bad-image and unrelated failures out: %j", (message) => {
		expect(isImageInputRejection({ message, statusCode: 400, requestHadImages: true })).toBe(false);
	});
});
