import type { ModelDefinition } from "../model-settings-service.js";

/** models.dev 给单个模型另行指定的 SDK 包（`provider.npm`），以及与服务商默认不同时的地址。 */
export interface CatalogModelEndpoint {
	npm: string;
	baseUrl?: string;
}

/**
 * 预设服务商只有一个默认协议与地址，网关却会把个别模型放在别的协议上。
 *
 * 同一地址上的 OpenAI 专用模型改走 Responses（模型配置支持按模型指定 api）；
 * 换了地址的（OpenCode Go 的 Claude、Gemini 走 `/anthropic`、`/google`）要按模型指定 baseUrl，
 * 模型配置还不支持，返回 `null` 不展示——列出来也只会在发消息时报错。
 */
export function applyModelEndpoint(
	model: ModelDefinition,
	endpoint: CatalogModelEndpoint | undefined,
): ModelDefinition | null {
	if (!endpoint) return model;
	if (endpoint.npm === "@ai-sdk/openai" && endpoint.baseUrl === undefined) {
		return { ...model, api: "openai-responses" };
	}
	return null;
}
