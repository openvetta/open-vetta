import { StorageSettingsView } from "@vetta-org/theme-ui/settings";
import { useSettingsPageHeader } from "./useSettingsPageHeader";
import { useStorageSettingsModel } from "./useStorageSettingsModel";
import { useWorktreeCleanupSettingsModel } from "./useWorktreeCleanupSettingsModel";

export function StorageSettings(): JSX.Element {
	const model = useStorageSettingsModel();
	const autoCleanup = useWorktreeCleanupSettingsModel();
	useSettingsPageHeader({ title: model.labels.title, description: model.labels.description });
	return <StorageSettingsView {...model} autoCleanup={autoCleanup} />;
}
