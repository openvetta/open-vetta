import { GeneralSettingsView } from "./GeneralSettingsView";
import { useGeneralSettingsModel } from "./useGeneralSettingsModel";
import { useSettingsPageHeader } from "./useSettingsPageHeader";

export function GeneralSettings(): JSX.Element {
	const model = useGeneralSettingsModel();
	useSettingsPageHeader({ title: model.labels.title });
	return <GeneralSettingsView model={model} />;
}
