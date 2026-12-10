import { useTranslation } from "react-i18next";
import { RuntimeConfigurationSections } from "./RuntimeConfigurationSections";
import { useRuntimeConfigurationModel } from "./useRuntimeConfigurationModel";
import { useSettingsPageHeader } from "./useSettingsPageHeader";
import { SETTINGS_SECTION } from "../registry";

/** 仍在调整的功能开关。条目来自 `presentation.group === "experimental"` 的运行时配置。 */
export function ExperimentalSettings(): JSX.Element {
	const { t } = useTranslation("settings");
	useSettingsPageHeader({ title: t("tabExperimental") });
	return (
		<RuntimeConfigurationSections
			model={useRuntimeConfigurationModel("experimental")}
			settingsSection={SETTINGS_SECTION["experimental-features"]}
		/>
	);
}
