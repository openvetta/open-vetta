import { SettingSection, SettingsPageShellView } from "@vetta-org/theme-ui/settings";
import { useTranslation } from "react-i18next";
import { SETTINGS_SECTION } from "../registry";
import { SwarmSettingsRows } from "./SwarmSettingsRows";
import { useSettingsPageHeader } from "./useSettingsPageHeader";
import { useSwarmSettingsModel } from "./useSwarmSettingsModel";

/** 设置 → 蜂巢模式：蜂群开关与它的全部设置；开关关闭时只有开关一行。 */
export function SwarmSettings(): JSX.Element {
	const { t } = useTranslation("settings");
	useSettingsPageHeader({ title: t("tabSwarm") });
	const model = useSwarmSettingsModel();
	return (
		<SettingsPageShellView>
			{/* 页头已是「蜂巢模式」，分组不再重复标题，只留给设置搜索定位。 */}
			<SettingSection title="" section={SETTINGS_SECTION["swarm-mode"]}>
				<SwarmSettingsRows model={model} />
			</SettingSection>
		</SettingsPageShellView>
	);
}
