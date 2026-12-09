import { useTranslation } from "react-i18next";
import { SettingsPageShellView } from "@vetta-org/theme-ui/settings";
import { ModelsDefaultModelSection } from "./ModelsDefaultModelSection";
import { ModelTransportSettingsSection } from "./ModelTransportSettingsSection";
import { ModelsProvidersSection } from "./ModelsProvidersSection";
import { PresetProvidersSection } from "./PresetProvidersSection";
import { useSettingsPageHeader } from "./useSettingsPageHeader";
import type { ModelTransportSettingsModel } from "./useModelTransportSettingsModel";
import type { ModelsSettingsModel } from "./useModelsSettingsModel";

export function ModelsSettingsView({
	model,
	transport,
}: {
	model: ModelsSettingsModel;
	transport: ModelTransportSettingsModel;
}): JSX.Element {
	const { t } = useTranslation("settings");
	useSettingsPageHeader({ title: model.config ? t("modelSettings.title") : t("modelsTitle") });

	return (
		<SettingsPageShellView
			loading={!model.config}
			loadingLabel={t("loading")}
			footer={
				model.config ? (
					<div className="mt-6 text-center text-[11px] text-muted-foreground/60">
						{t("configFilePath")}: ~/.vetta/agent/models.json
					</div>
				) : undefined
			}
		>
			{model.config && (
				<>
					<ModelsDefaultModelSection model={model} />
					<PresetProvidersSection config={model.config} saveConfig={model.saveConfig} />
					<ModelsProvidersSection model={model} />
					<ModelTransportSettingsSection model={transport} />
				</>
			)}
		</SettingsPageShellView>
	);
}
