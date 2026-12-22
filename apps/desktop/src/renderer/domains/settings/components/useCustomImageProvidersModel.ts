import { useCallback, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import type { CustomImageProviderSummary } from "../../../../preload/api-types/media";
import { recordSettingsUsage } from "./recordSettingsUsage";

export interface CustomImageProviderDraft {
	id?: string;
	name: string;
	baseUrl: string;
	apiKey: string;
	model: string;
	supportsTextToImage: boolean;
	supportsImageToImage: boolean;
	/** 编辑时：库里已有 key，留空即沿用。 */
	hasStoredApiKey: boolean;
}

type CustomLabelKey =
	| "add"
	| "apiKey"
	| "apiKeyKeepHint"
	| "baseUrl"
	| "cancel"
	| "delete"
	| "description"
	| "edit"
	| "model"
	| "name"
	| "save"
	| "supportsImageToImage"
	| "supportsTextToImage"
	| "title";

const CUSTOM_LABEL_KEYS: readonly CustomLabelKey[] = [
	"add",
	"apiKey",
	"apiKeyKeepHint",
	"baseUrl",
	"cancel",
	"delete",
	"description",
	"edit",
	"model",
	"name",
	"save",
	"supportsImageToImage",
	"supportsTextToImage",
	"title",
];

export interface CustomImageProvidersModel {
	providers: readonly CustomImageProviderSummary[];
	draft: CustomImageProviderDraft | null;
	error: string | null;
	saving: boolean;
	startAdd: () => void;
	startEdit: (id: string) => void;
	cancel: () => void;
	updateDraft: (patch: Partial<CustomImageProviderDraft>) => void;
	save: () => Promise<void>;
	remove: (id: string) => Promise<void>;
	labels: Record<CustomLabelKey, string>;
}

/** 自定义图片服务的增删改表单；`reload` 在写入后刷新服务列表与上方两个下拉。 */
export function useCustomImageProvidersModel(
	providers: readonly CustomImageProviderSummary[],
	reload: () => Promise<void>,
): CustomImageProvidersModel {
	const { t } = useTranslation("settings");
	const [draft, setDraft] = useState<CustomImageProviderDraft | null>(null);
	const [error, setError] = useState<string | null>(null);
	const [saving, setSaving] = useState(false);

	const startAdd = useCallback(() => {
		setError(null);
		setDraft({
			name: "",
			baseUrl: "",
			apiKey: "",
			model: "",
			supportsTextToImage: true,
			supportsImageToImage: false,
			hasStoredApiKey: false,
		});
	}, []);

	const startEdit = useCallback(
		(id: string) => {
			const entry = providers.find((candidate) => candidate.id === id);
			if (!entry) return;
			setError(null);
			setDraft({
				id: entry.id,
				name: entry.name,
				baseUrl: entry.baseUrl,
				apiKey: "",
				model: entry.model,
				supportsTextToImage: entry.supportsTextToImage,
				supportsImageToImage: entry.supportsImageToImage,
				hasStoredApiKey: entry.hasApiKey,
			});
		},
		[providers],
	);

	const cancelDraft = useCallback(() => {
		setDraft(null);
		setError(null);
	}, []);

	const updateDraft = useCallback((patch: Partial<CustomImageProviderDraft>) => {
		setDraft((current) => (current ? { ...current, ...patch } : current));
	}, []);

	const saveDraft = useCallback(async (): Promise<void> => {
		if (!draft) return;
		const name = draft.name.trim();
		const model = draft.model.trim();
		const baseUrl = draft.baseUrl.trim();
		const apiKey = draft.apiKey.trim();
		if (!name || !model || !baseUrl) return setError(t("agentSettings.imageGeneration.custom.errors.required"));
		if (!/^https?:\/\//i.test(baseUrl)) {
			return setError(t("agentSettings.imageGeneration.custom.errors.baseUrl"));
		}
		if (!draft.supportsTextToImage && !draft.supportsImageToImage) {
			return setError(t("agentSettings.imageGeneration.custom.errors.capability"));
		}
		if (!apiKey && !draft.hasStoredApiKey) {
			return setError(t("agentSettings.imageGeneration.custom.errors.apiKey"));
		}
		setSaving(true);
		setError(null);
		try {
			await window.vetta.media.customImageProviders.save({
				...(draft.id ? { id: draft.id } : {}),
				name,
				baseUrl,
				model,
				supportsTextToImage: draft.supportsTextToImage,
				supportsImageToImage: draft.supportsImageToImage,
				...(apiKey ? { apiKey } : {}),
			});
			setDraft(null);
			recordSettingsUsage({ tab: "agent", action: "saved", target: "custom-image-provider" });
			await reload();
		} catch (cause) {
			// 主进程的校验错误文案不含 key；key 只存在于 draft 里，不进错误。
			const message =
				cause instanceof Error ? cause.message.replace(/^Error invoking remote method '[^']+': /, "") : "";
			setError(t("agentSettings.imageGeneration.custom.errors.saveFailed", { message }));
		} finally {
			setSaving(false);
		}
	}, [draft, reload, t]);

	const remove = useCallback(
		async (id: string): Promise<void> => {
			try {
				await window.vetta.media.customImageProviders.remove(id);
				recordSettingsUsage({ tab: "agent", action: "deleted", target: "custom-image-provider" });
			} finally {
				await reload();
			}
		},
		[reload],
	);

	const labels = useMemo(
		() =>
			Object.fromEntries(
				CUSTOM_LABEL_KEYS.map((key) => [key, t(`agentSettings.imageGeneration.custom.${key}`)]),
			) as Record<CustomLabelKey, string>,
		[t],
	);

	return {
		providers,
		draft,
		error,
		saving,
		startAdd,
		startEdit,
		cancel: cancelDraft,
		updateDraft,
		save: saveDraft,
		remove,
		labels,
	};
}
