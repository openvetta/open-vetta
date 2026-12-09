import { LauncherSettingsView } from "@vetta-org/theme-ui/settings";
import { useLauncherSettingsModel } from "./useLauncherSettingsModel";
import { useSettingsPageHeader } from "./useSettingsPageHeader";

export function LauncherSettings(): JSX.Element {
	const model = useLauncherSettingsModel();
	useSettingsPageHeader({ title: model.labels.title, description: model.labels.subtitle });
	return <LauncherSettingsView {...model} />;
}
