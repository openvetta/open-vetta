import { describe, expect, it } from "vitest";
import { type ChatErrorKind, classifyChatError } from "./classifyChatError";

/**
 * 从 coding-agent `src/core/session/retry-controller.ts:70` / `:78` 逐字抄来的两条
 * 正则。这里不是要测 coding-agent，而是把「重试策略」与「文案分类」的一致性钉死：
 * 任一侧改了正则，下面的断言会先炸。抄的时候不要顺手改写。
 */
const RETRY_CONTROLLER_NON_RETRYABLE =
	/额度已用尽|额度不足|窗口额度|余额不足|Token Plan|insufficient.?quota|insufficient.?balance|quota.?exhausted|quota.?exceeded|out of quota|exceeded your current quota/i;
const RETRY_CONTROLLER_RETRYABLE =
	/overloaded|rate.?limit|too many requests|no capacity available|model.?capacity.?exhausted|429|500|502|503|504|service.?unavailable|server error|internal error|connection.?error|connection.?refused|other side closed|fetch failed|upstream.?connect|reset before headers|terminated|retry delay|ECONNREFUSED|ECONNRESET|ETIMEDOUT|ENOTFOUND|EAI_AGAIN|EPIPE|EHOSTUNREACH|ENETUNREACH/i;

function isRetryableByController(text: string): boolean {
	if (RETRY_CONTROLLER_NON_RETRYABLE.test(text)) return false;
	return RETRY_CONTROLLER_RETRYABLE.test(text);
}

/** 真实出现过的错误样本：网关中文串、provider 原生 JSON、Node 网络错误。 */
const SAMPLES: ReadonlyArray<{ text: string; kind: ChatErrorKind }> = [
	// quota
	{ text: "429 Token Plan 5h 窗口额度已用尽，将于 2026-08-06 18:00 重置", kind: "quota" },
	{ text: "余额不足，请充值后重试", kind: "quota" },
	{ text: '{"error":{"type":"insufficient_quota","message":"You exceeded your current quota"}}', kind: "quota" },
	// auth
	{ text: "401 Unauthorized", kind: "auth" },
	{ text: '{"error":{"type":"authentication_error","message":"invalid x-api-key"}}', kind: "auth" },
	{ text: "No API key found for provider anthropic", kind: "auth" },
	// rate_limit
	{ text: '429 {"error":{"type":"rate_limit_exceeded"}}', kind: "rate_limit" },
	{ text: '{"type":"overloaded_error","message":"Overloaded"}', kind: "rate_limit" },
	// server
	{ text: "500 Internal Server Error", kind: "server" },
	{ text: "503 Service Unavailable", kind: "server" },
	{
		text: '{"error":{"message":"No capacity available for model gpt-oss-120b-medium","details":[{"reason":"MODEL_CAPACITY_EXHAUSTED"}]}}',
		kind: "server",
	},
	{ text: "upstream connect error or disconnect/reset before headers", kind: "server" },
	// network
	{ text: "TypeError: fetch failed", kind: "network" },
	{ text: "connect ECONNREFUSED 127.0.0.1:8080", kind: "network" },
	{ text: "terminated", kind: "network" },
	// unknown
	{ text: "Assistant response ended with error", kind: "unknown" },
	{ text: "", kind: "unknown" },
];

describe("classifyChatError", () => {
	for (const { text, kind } of SAMPLES) {
		it(`归类「${text.slice(0, 40) || "(空串)"}」→ ${kind}`, () => {
			expect(classifyChatError(text)).toBe(kind);
		});
	}

	it("配额类必须与 retry-controller 的「不可重试」一致", () => {
		for (const { text, kind } of SAMPLES) {
			if (kind !== "quota") continue;
			expect(isRetryableByController(text), text).toBe(false);
		}
	});

	it("限流 / 服务端 / 网络类必须落在 retry-controller 的「可重试」里", () => {
		for (const { text, kind } of SAMPLES) {
			if (kind !== "rate_limit" && kind !== "server" && kind !== "network") continue;
			expect(isRetryableByController(text), text).toBe(true);
		}
	});

	it("本地非 provider 错误且无 statusCode 时归类为 unknown，不被消息里的数字误伤", () => {
		const versionConflict = "Conversation 2acf2cb5-26d0-442d-842a-69f49fe59a82 is at version 522, expected 521";
		expect(classifyChatError(versionConflict, { origin: "runtime" })).toBe("unknown");
		expect(classifyChatError("Tool exited with code 401", { origin: "tool" })).toBe("unknown");
		expect(classifyChatError("Extension failed after 429 retries", { origin: "extension" })).toBe("unknown");
		expect(classifyChatError("Local internal error 503", { origin: "runtime" })).toBe("unknown");
	});

	it("非 provider 错误携带真实 statusCode 时仍按状态码或文本归类", () => {
		expect(classifyChatError("Request failed", { origin: "extension", statusCode: 503 })).toBe("server");
		expect(classifyChatError("Request failed", { origin: "runtime", statusCode: 401 })).toBe("auth");
		expect(classifyChatError("Request failed", { origin: "tool", statusCode: 429 })).toBe("rate_limit");
		expect(classifyChatError("Request failed", { origin: "provider", statusCode: 402 })).toBe("quota");
		expect(classifyChatError("Request failed", { origin: "provider", statusCode: 400 })).toBe("unknown");
	});

	it("provider 错误保留既定优先级（配额优先于 429）", () => {
		expect(
			classifyChatError("429 Token Plan 5h 窗口额度已用尽，将于 2026-08-06 18:00 重置", {
				origin: "provider",
				statusCode: 429,
			}),
		).toBe("quota");
		expect(
			classifyChatError("You exceeded your current quota", {
				origin: "provider",
				statusCode: 429,
			}),
		).toBe("quota");
	});

	it("402 仅在独立词边界处命中 quota，不误伤 UUID 或普通数字", () => {
		expect(classifyChatError("Conversation 2acf2cb5-26d0-402d-842a-69f49fe59a82 failed")).toBe("unknown");
		expect(classifyChatError("Expected 14020 items")).toBe("unknown");
		expect(classifyChatError("HTTP 402")).toBe("quota");
		expect(classifyChatError("402 Payment Required")).toBe("quota");
	});
});
