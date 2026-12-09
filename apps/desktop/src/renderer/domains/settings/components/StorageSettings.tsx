import { StorageSettingsView } from "@vetta-org/theme-ui/settings";
import { useSettingsPageHeader } from "./useSettingsPageHeader";
import { useStorageSettingsModel } from "./useStorageSettingsModel";

export function StorageSettings(): JSX.Element {
	const model = useStorageSettingsModel();
	useSettingsPageHeader({ title: model.labels.title, description: model.labels.description });
	return <StorageSettingsView {...model} />;
}
