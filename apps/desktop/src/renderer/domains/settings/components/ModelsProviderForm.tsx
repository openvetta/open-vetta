import { useTranslation } from "react-i18next";
import { ModelsProviderFormView } from "@vetta-org/theme-ui/settings";
import { API_OPTIONS, type ProviderFormState } from "./useModelsSettingsModel";

export function ModelsProviderForm({
	form,
	setForm,
	onSave,
	onCancel,
	saving,
	saveLabel,
	replacingApiKey = false,
	inheritingApiKey = false,
	onCopyApiKey,
}: {
	form: ProviderFormState;
	setForm: React.Dispatch<React.SetStateAction<ProviderFormState>>;
	onSave: () => void;
	onCancel: () => void;
	saving: boolean;
	saveLabel: string;
	replacingApiKey?: boolean;
	/** 复制服务商：Key 留空时沿用原服务商的。 */
	inheritingApiKey?: boolean;
	onCopyApiKey?: () => void;
}): JSX.Element {
	const { t } = useTranslation("settings");
	const apiKeyPlaceholder = inheritingApiKey
		? "inheritApiKeyPlaceholder"
		: replacingApiKey
			? "replaceApiKeyPlaceholder"
			: "apiKeyPlaceholder";
	return (
		<ModelsProviderFormView
			form={form}
			onChange={(patch) => setForm((current) => ({ ...current, ...patch }))}
			onSave={onSave}
			onCancel={onCancel}
			saving={saving}
			saveLabel={saveLabel}
			apiOptions={API_OPTIONS}
			onCopyApiKey={onCopyApiKey}
			labels={{
				providerName: t("providerName"),
				apiType: t("apiType"),
				apiKeyPlaceholder: t(apiKeyPlaceholder),
				customHeaders: t("customHeaders"),
				useAuthHeader: t("useAuthHeader"),
				cancel: t("cancel"),
				namePlaceholder: "e.g. ollama, lm-studio",
				baseUrlPlaceholder: "e.g. http://localhost:11434/v1",
				copyApiKey: t("copyApiKey"),
			}}
		/>
	);
}
