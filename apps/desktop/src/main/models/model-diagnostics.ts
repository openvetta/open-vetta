import { isAnthropicSubscriptionToken } from "@vetta/ai/protocol";
import type { LocalModelConfigIssue } from "@vetta/coding-agent/host-services";
import type { ModelConfigIssue, ModelsDiagnosticsSnapshot } from "../../preload/api-types/models.js";
import { getOrCreateSharedModelRuntime } from "../agent-runtime/host-services.js";
import { mainT } from "../i18n/index.js";
import { getDesktopModelCredentialStore } from "./model-credential-store.js";
import { getModelsConfigPath, type ModelsConfig, readModelsConfigFileSync } from "./model-settings-service.js";

export interface ModelsDiagnosticsProviderSummary {
	readonly id: string;
	readonly api?: string;
	readonly source?: "template" | "magpie";
	readonly disabled: boolean;
	readonly hasBaseUrl: boolean;
	readonly hasCredentials: boolean;
	readonly modelCount: number;
}

export interface ModelsDiagnosticsReport extends ModelsDiagnosticsSnapshot {
	readonly modelsJsonPath: string;
	readonly providers: readonly ModelsDiagnosticsProviderSummary[];
}

function isAnthropicProvider(provider: ModelsConfig["providers"][string]): boolean {
	if (provider.api === "anthropic-messages") return true;
	if (provider.api !== undefined) return false;
	const raw = provider.baseUrl?.trim();
	if (!raw) return false;
	try {
		return new URL(raw).hostname === "api.anthropic.com";
	} catch {
		return false;
	}
}

export function findSubscriptionCredentialIssues(
	providers: ModelsConfig["providers"],
	resolveLiteralKey: (providerId: string) => string | undefined,
): ModelConfigIssue[] {
	const issues: ModelConfigIssue[] = [];
	for (const [providerId, provider] of Object.entries(providers)) {
		if (!isAnthropicProvider(provider)) continue;
		const key = resolveLiteralKey(providerId);
		if (key && isAnthropicSubscriptionToken(key)) {
			issues.push({
				scope: "provider",
				provider: providerId,
				message: mainT("modelProvider.subscriptionTokenUnsupported", { provider: providerId }),
			});
		}
	}
	return issues;
}

function resolveStoredLiteralKey(config: ModelsConfig): (providerId: string) => string | undefined {
	const credentialStore = getDesktopModelCredentialStore();
	return (providerId) => {
		const provider = config.providers[providerId];
		if (!provider) return undefined;
		if (provider.credentialRef) {
			return credentialStore.get(provider.credentialRef);
		}
		const apiKey = provider.apiKey?.trim();
		if (!apiKey || apiKey.startsWith("env:") || apiKey.startsWith("cmd:")) return undefined;
		return apiKey;
	};
}

export function buildModelsDiagnosticsSnapshot(input: {
	readonly availableModelCount: number;
	readonly config: ModelsConfig | null;
	readonly issues: readonly LocalModelConfigIssue[];
	readonly extraIssues?: readonly ModelConfigIssue[];
}): ModelsDiagnosticsSnapshot {
	const providers = input.config ? Object.values(input.config.providers) : [];
	return {
		availableModelCount: input.availableModelCount,
		configuredProviderCount: providers.length,
		enabledProviderCount: providers.filter((provider) => !provider.disabled).length,
		issues: [...input.issues.map(toPublicIssue), ...(input.extraIssues ?? [])],
	};
}

/** 供诊断包导出的脱敏摘要：只含结构与校验结果，绝不输出任何 API Key、凭据引用或请求头值。 */
export function buildModelsDiagnosticsReport(input: {
	readonly modelsJsonPath: string;
	readonly availableModelCount: number;
	readonly config: ModelsConfig | null;
	readonly issues: readonly LocalModelConfigIssue[];
	readonly extraIssues?: readonly ModelConfigIssue[];
}): ModelsDiagnosticsReport {
	const snapshot = buildModelsDiagnosticsSnapshot(input);
	const providers: ModelsDiagnosticsProviderSummary[] = input.config
		? Object.entries(input.config.providers).map(([id, provider]) => ({
				id,
				...(provider.api === undefined ? {} : { api: provider.api }),
				...(provider.source === undefined ? {} : { source: provider.source }),
				disabled: Boolean(provider.disabled),
				hasBaseUrl: Boolean(provider.baseUrl?.trim()),
				hasCredentials: Boolean(provider.apiKey || provider.credentialRef),
				modelCount: Array.isArray(provider.models) ? provider.models.length : 0,
			}))
		: [];
	return {
		...snapshot,
		modelsJsonPath: input.modelsJsonPath,
		providers,
	};
}

export function getDesktopModelsDiagnostics(): ModelsDiagnosticsSnapshot {
	const runtime = getOrCreateSharedModelRuntime();
	const config = readModelsConfigFileSync();
	const extraIssues = config
		? findSubscriptionCredentialIssues(config.providers, resolveStoredLiteralKey(config))
		: [];
	return buildModelsDiagnosticsSnapshot({
		availableModelCount: runtime.getAvailable().length,
		config,
		issues: runtime.getLoadIssues(),
		extraIssues,
	});
}

export function getDesktopModelsDiagnosticsReport(): ModelsDiagnosticsReport {
	const runtime = getOrCreateSharedModelRuntime();
	const config = readModelsConfigFileSync();
	const extraIssues = config
		? findSubscriptionCredentialIssues(config.providers, resolveStoredLiteralKey(config))
		: [];
	return buildModelsDiagnosticsReport({
		modelsJsonPath: getModelsConfigPath(),
		availableModelCount: runtime.getAvailable().length,
		config,
		issues: runtime.getLoadIssues(),
		extraIssues,
	});
}

function toPublicIssue(issue: LocalModelConfigIssue): ModelConfigIssue {
	return issue.scope === "provider"
		? { scope: "provider", provider: issue.provider, message: issue.message }
		: { scope: "file", message: issue.message };
}
