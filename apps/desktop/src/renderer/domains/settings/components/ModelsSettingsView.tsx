import { SponsorBanners } from "@shared/sponsors/SponsorBanners";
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

	const customProviderSet = new Set(model.providerNames ?? []);
	const otherProviderErrors = Object.entries(model.providerErrors ?? {}).filter(
		([providerId]) => !customProviderSet.has(providerId),
	);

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
					{model.fileConfigError && (
						<div
							role="alert"
							className="mb-4 flex items-start gap-2.5 rounded-xl border border-destructive/30 bg-destructive/10 px-4 py-3 text-[12px] text-destructive"
						>
							<span className="icon-[solar--danger-triangle-linear] mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
							<div className="min-w-0 flex-1 space-y-1">
								<div className="font-medium">{t("modelsConfigFileInvalidTitle")}</div>
								<div className="break-words font-mono text-[11px]">{model.fileConfigError}</div>
							</div>
						</div>
					)}
					{otherProviderErrors.length > 0 && (
						<div
							role="alert"
							className="mb-4 flex items-start gap-2.5 rounded-xl border border-destructive/30 bg-destructive/10 px-4 py-3 text-[12px] text-destructive"
						>
							<span className="icon-[solar--danger-triangle-linear] mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
							<div className="min-w-0 flex-1 space-y-1">
								<div className="font-medium">{t("modelsConfigOtherInvalidTitle")}</div>
								<ul className="space-y-0.5 font-mono text-[11px]">
									{otherProviderErrors.map(([providerId, reason]) => (
										<li key={providerId} className="break-words">
											{providerId}: {reason}
										</li>
									))}
								</ul>
							</div>
						</div>
					)}
					<ModelsDefaultModelSection model={model} />
					<SponsorBanners placement="provider-card" />
					<PresetProvidersSection config={model.config} saveConfig={model.saveConfig} />
					<ModelsProvidersSection model={model} />
					<ModelTransportSettingsSection model={transport} />
				</>
			)}
		</SettingsPageShellView>
	);
}
