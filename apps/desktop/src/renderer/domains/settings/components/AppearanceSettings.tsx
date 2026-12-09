import { AppearanceSettingsView } from "./AppearanceSettingsView";
import { useAppearanceSettingsModel } from "./useAppearanceSettingsModel";
import { useSettingsPageHeader } from "./useSettingsPageHeader";

export function AppearanceSettings(): JSX.Element {
	const model = useAppearanceSettingsModel();
	useSettingsPageHeader({ title: model.labels.title });
	return <AppearanceSettingsView model={model} />;
}
