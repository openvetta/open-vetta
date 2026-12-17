import type { ModelsConfigData } from "@preload/api";
import { modelCatalog } from "@shared/store/model-catalog";
import { localModelsConfigAtom } from "@shared/store/model-catalog-atoms";
import { isAvailableChatModel } from "@shared/store/new-chat-model";
import { useAtomValue } from "jotai";
import { useCallback, useEffect, useMemo } from "react";

export interface ModelOption {
	provider: string;
	modelId: string;
	displayName: string;
	/** "provider/modelId" */
	key: string;
	/** Whether this model comes from the remote server */
	remote?: boolean;
	/** Tags from server config */
	tags?: string[];
	/** Whether this model supports image input */
	supportsImage?: boolean;
	/** 输入模态（text / image / …），模型详情里展示 */
	inputModalities?: string[];
	/** 上下文窗口（tokens） */
	contextWindow?: number;
	/** 最大输出（tokens） */
	maxTokens?: number;
	/** API type ("openai-completions" / "openai-responses" / ...), for reasoning preset fallback */
	api?: string;
	/** Whether the model is reasoning-capable */
	reasoning?: boolean;
	/** Configured reasoning levels; empty/undefined falls back to the api-type preset */
	reasoningLevels?: string[];
	/** Default reasoning level when the user has not chosen one */
	defaultReasoningLevel?: string;
	/** Per-model billing multipliers relative to the credit base (undefined for local BYOK) */
	multiplier?: { input: number; output: number; cacheRead: number; cacheWrite: number };
}

function flattenModels(config: ModelsConfigData): ModelOption[] {
	const result: ModelOption[] = [];
	for (const [provider, providerConfig] of Object.entries(config.providers)) {
		// 用户停用的服务商：保留配置与密钥，但不再出现在任何模型选择里。
		if (providerConfig.disabled) continue;
		for (const model of providerConfig.models ?? []) {
			const raw = model as Record<string, unknown>;
			result.push({
				provider,
				modelId: model.id,
				displayName: model.name || model.id,
				key: `${provider}/${model.id}`,
				tags: Array.isArray(raw.tags) ? (raw.tags as string[]) : undefined,
				supportsImage: model.input?.includes("image") ?? false,
				inputModalities: model.input?.length ? [...model.input] : undefined,
				contextWindow: model.contextWindow,
				maxTokens: model.maxTokens,
				api: model.api ?? providerConfig.api,
				reasoning: model.reasoning,
				reasoningLevels: model.reasoningLevels,
				defaultReasoningLevel: model.defaultReasoningLevel,
				multiplier: (raw.multiplier as ModelOption["multiplier"]) ?? undefined,
			});
		}
	}
	return result;
}

export interface UseModelOptionsResult {
	/** Local configured model options */
	options: ModelOption[];
	/** Options grouped by provider, in insertion order */
	grouped: Map<string, ModelOption[]>;
	/** Configured default model key, if any */
	defaultKey: string | undefined;
	/** Resolve a provider's icon symbol */
	iconFor: (provider: string) => string | undefined;
	/** Resolve a provider's display label for group headers */
	labelFor: (provider: string) => string;
}

/**
 * Shared loader for the model picker: reads local models.json and exposes
 * grouping + provider label/icon helpers. Used by every model selector so the
 * option list and provider metadata stay consistent across the app.
 *
 * 数据来自 modelCatalog 的共享 atom：设置页保存本地 provider 或外部修改文件后
 * 会立刻反映到所有已挂载的选择器上，无需重启应用。
 */
export function useModelOptions(): UseModelOptionsResult {
	const config = useAtomValue(localModelsConfigAtom);

	// 挂载即校验一次；TTL 内命中缓存不会真的打接口，所以多个选择器同时挂载也只有一次请求。
	useEffect(() => {
		void modelCatalog.revalidate();
	}, []);

	const options = useMemo(() => (config ? flattenModels(config) : []), [config]);

	const grouped = useMemo(() => {
		const groups = new Map<string, ModelOption[]>();
		for (const m of options) {
			const list = groups.get(m.provider) ?? [];
			list.push(m);
			groups.set(m.provider, list);
		}
		return groups;
	}, [options]);

	const iconFor = useCallback(
		(provider: string): string | undefined => {
			const local = config?.providers[provider] as { icon?: string } | undefined;
			return local?.icon;
		},
		[config],
	);

	const labelFor = useCallback(
		(provider: string): string => {
			const local = config?.providers[provider] as { displayName?: string } | undefined;
			if (local?.displayName) return local.displayName;
			return provider;
		},
		[config],
	);

	// 默认模型只在当前目录可选时才允许被自动应用。
	const defaultModel = config?.defaultModel;
	const defaultKey = config && defaultModel && isAvailableChatModel(config, defaultModel) ? defaultModel : undefined;

	return { options, grouped, defaultKey, iconFor, labelFor };
}
