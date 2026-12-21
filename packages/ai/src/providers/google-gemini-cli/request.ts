import type { ThinkingConfig } from "@google/genai";
import { getClientUserAgent } from "../../client-identity.js";
import { providerAuthenticationError } from "../../provider-kit/index.js";
import type { Context, Model } from "../../types.js";
import { sanitizeSurrogates } from "../../utils/sanitize-unicode.js";
import { convertMessages, convertTools, mapToolChoice } from "../google-shared.js";
import type { GoogleGeminiCliOptions } from "./options.js";
import type { CloudCodeAssistRequest } from "./protocol.js";

const DEFAULT_ENDPOINT = "https://cloudcode-pa.googleapis.com";
const CLAUDE_THINKING_BETA_HEADER = "interleaved-thinking-2025-05-14";

function buildCloudCodeIdentityHeaders(): Record<string, string> {
	return {
		"User-Agent": getClientUserAgent(),
		"Client-Metadata": JSON.stringify({
			ideType: "IDE_UNSPECIFIED",
			platform: "PLATFORM_UNSPECIFIED",
			pluginType: "GEMINI",
		}),
	};
}

export interface GoogleCloudCodeCredentials {
	accessToken: string;
	projectId: string;
}

export function parseGoogleCloudCodeCredentials(
	model: Model<"google-gemini-cli">,
	apiKeyRaw?: string,
): GoogleCloudCodeCredentials {
	if (!apiKeyRaw) {
		throw providerAuthenticationError(model, "Google Cloud Code Assist requires OAuth credentials.");
	}
	let parsed: { token?: string; projectId?: string };
	try {
		parsed = JSON.parse(apiKeyRaw) as { token?: string; projectId?: string };
	} catch (error) {
		throw providerAuthenticationError(model, "Invalid Google Cloud Code Assist credentials.", error);
	}
	if (!parsed.token || !parsed.projectId) {
		throw providerAuthenticationError(model, "Missing token or projectId in Google Cloud credentials.");
	}
	return { accessToken: parsed.token, projectId: parsed.projectId };
}

export function resolveGoogleCloudCodeEndpoints(model: Model<"google-gemini-cli">): readonly string[] {
	const baseUrl = model.baseUrl?.trim();
	if (baseUrl) return [baseUrl];
	return [DEFAULT_ENDPOINT];
}

export function buildGoogleCloudCodeHeaders(
	model: Model<"google-gemini-cli">,
	accessToken: string,
	options?: GoogleGeminiCliOptions,
): Record<string, string> {
	return {
		Authorization: `Bearer ${accessToken}`,
		"Content-Type": "application/json",
		Accept: "text/event-stream",
		...buildCloudCodeIdentityHeaders(),
		...(isClaudeThinkingModel(model.id) ? { "anthropic-beta": CLAUDE_THINKING_BETA_HEADER } : {}),
		...options?.headers,
	};
}

export function buildGoogleCloudCodeUrl(endpoint: string): string {
	return `${endpoint}/v1internal:streamGenerateContent?alt=sse`;
}

export function buildRequest(
	model: Model<"google-gemini-cli">,
	context: Context,
	projectId: string,
	options: GoogleGeminiCliOptions = {},
): CloudCodeAssistRequest {
	const generationConfig: CloudCodeAssistRequest["request"]["generationConfig"] = {};
	if (options.temperature !== undefined) generationConfig.temperature = options.temperature;
	if (options.maxTokens !== undefined) generationConfig.maxOutputTokens = options.maxTokens;
	if (options.thinking?.enabled && model.reasoning) {
		generationConfig.thinkingConfig = { includeThoughts: true };
		if (options.thinking.level !== undefined) {
			generationConfig.thinkingConfig.thinkingLevel = options.thinking.level as ThinkingConfig["thinkingLevel"];
		} else if (options.thinking.budgetTokens !== undefined) {
			generationConfig.thinkingConfig.thinkingBudget = options.thinking.budgetTokens;
		}
	}

	const request: CloudCodeAssistRequest["request"] = { contents: convertMessages(model, context) };
	request.sessionId = options.sessionId;
	if (context.systemPrompt) {
		request.systemInstruction = { parts: [{ text: sanitizeSurrogates(context.systemPrompt) }] };
	}
	if (Object.keys(generationConfig).length > 0) request.generationConfig = generationConfig;
	if (context.tools && context.tools.length > 0) {
		request.tools = convertTools(context.tools, model.id.startsWith("claude-"));
		if (options.toolChoice) {
			request.toolConfig = { functionCallingConfig: { mode: mapToolChoice(options.toolChoice) } };
		}
	}
	return {
		project: projectId,
		model: model.id,
		request,
		userAgent: "vetta",
		requestId: `vetta-${Date.now()}-${Math.random().toString(36).slice(2, 11)}`,
	};
}

function isClaudeThinkingModel(modelId: string): boolean {
	const normalized = modelId.toLowerCase();
	return normalized.includes("claude") && normalized.includes("thinking");
}
