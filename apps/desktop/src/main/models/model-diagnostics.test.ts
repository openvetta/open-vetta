import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("electron", () => ({
	app: { getSystemLocale: () => "en-US", getLocale: () => "en-US" },
}));
vi.mock("../config/desktop-config-store.js", () => ({ readConfigSync: () => ({ language: "en" }) }));

import { applyLanguagePreference, initAppLanguage } from "../i18n/index.js";
import {
	buildModelsDiagnosticsReport,
	buildModelsDiagnosticsSnapshot,
	findSubscriptionCredentialIssues,
} from "./model-diagnostics.js";

describe("models diagnostics", () => {
	it("summarizes configured, enabled, and available counts alongside structured issues", () => {
		const snapshot = buildModelsDiagnosticsSnapshot({
			availableModelCount: 1,
			config: {
				providers: {
					healthy: {
						baseUrl: "https://healthy.example.com/v1",
						api: "openai-completions",
						models: [{ id: "m1" }],
					},
					broken: { baseUrl: "https://broken.example.com/v1", models: [{ id: "m2" }] },
					paused: {
						baseUrl: "https://paused.example.com/v1",
						api: "openai-completions",
						disabled: true,
						models: [{ id: "m3" }],
					},
				},
			},
			issues: [
				{
					scope: "provider",
					provider: "broken",
					message: 'Provider broken, model m2: no "api" specified. Set at provider or model level.',
					filePath: "/tmp/models.json",
				},
			],
		});

		expect(snapshot).toEqual({
			availableModelCount: 1,
			configuredProviderCount: 3,
			enabledProviderCount: 2,
			issues: [
				{
					scope: "provider",
					provider: "broken",
					message: 'Provider broken, model m2: no "api" specified. Set at provider or model level.',
				},
			],
		});
	});

	it("redacts secrets and headers from the diagnostics bundle report", () => {
		const report = buildModelsDiagnosticsReport({
			modelsJsonPath: "/Users/me/.vetta/agent/models.json",
			availableModelCount: 0,
			config: {
				providers: {
					local: {
						baseUrl: "https://token.example.com/v1",
						apiKey: "sk-super-secret-value",
						credentialRef: "vault-secret-ref-123",
						headers: { Authorization: "Bearer top-secret" },
						api: "openai-completions",
						models: [{ id: "deepseek-v4.1-flash-1017" }],
					},
				},
			},
			issues: [
				{
					scope: "provider",
					provider: "local",
					message: "models/0/reasoningLevels/1: Expected string length greater or equal to 1",
					filePath: "/Users/me/.vetta/agent/models.json",
				},
			],
		});

		const serialized = JSON.stringify(report);
		expect(serialized).not.toContain("sk-super-secret-value");
		expect(serialized).not.toContain("vault-secret-ref-123");
		expect(serialized).not.toContain("top-secret");
		expect(report.providers).toEqual([
			{
				id: "local",
				api: "openai-completions",
				disabled: false,
				hasBaseUrl: true,
				hasCredentials: true,
				modelCount: 1,
			},
		]);
	});
});

describe("findSubscriptionCredentialIssues", () => {
	beforeEach(() => {
		initAppLanguage();
		applyLanguagePreference("en");
	});

	it("flags Anthropic subscription tokens in English and Chinese without leaking the secret", () => {
		const providers = {
			claude: { baseUrl: "https://api.anthropic.com", api: "anthropic-messages", models: [] },
			claudeApiKey: { baseUrl: "https://api.anthropic.com", api: "anthropic-messages", models: [] },
			openai: { baseUrl: "https://api.openai.com/v1", api: "openai-completions", models: [] },
		};
		const keys: Record<string, string> = {
			claude: "sk-ant-oat01-secret-token-value",
			claudeApiKey: "sk-ant-api03-valid",
			openai: "sk-ant-oat01-ignored-non-anthropic",
		};

		const enIssues = findSubscriptionCredentialIssues(providers, (id) => keys[id]);
		expect(enIssues).toHaveLength(1);
		expect(enIssues[0]).toMatchObject({ scope: "provider", provider: "claude" });
		expect(enIssues[0]?.message).toContain("subscription token");
		expect(JSON.stringify(enIssues)).not.toContain("secret-token-value");

		applyLanguagePreference("zh");
		const zhIssues = findSubscriptionCredentialIssues(providers, (id) => keys[id]);
		expect(zhIssues).toHaveLength(1);
		expect(zhIssues[0]?.message).toMatch(/[\u4e00-\u9fff]/);
		expect(JSON.stringify(zhIssues)).not.toContain("secret-token-value");
	});
});
