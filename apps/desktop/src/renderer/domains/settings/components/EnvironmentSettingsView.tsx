import { EnvironmentSettingsView as ThemeEnvironmentSettingsView } from "@vetta-org/theme-ui/settings";
import { SettingsAiAssist } from "../ai-assist";
import { SETTINGS_SECTION } from "../registry";
import { ProxySettingsSection } from "./ProxySettingsSection";
import type { EnvironmentSettingsModel } from "./useEnvironmentSettingsModel";
import { useProxySettingsModel } from "./useProxySettingsModel";

export interface EnvironmentSettingsViewProps {
	model: EnvironmentSettingsModel;
}

export function EnvironmentSettingsView({ model }: EnvironmentSettingsViewProps): JSX.Element {
	const proxy = useProxySettingsModel();

	return (
		<ThemeEnvironmentSettingsView
			busy={model.busy}
			error={model.error}
			git={{
				...model.git,
				onCopyCommand: (command) => void model.actions.copyGitCommand(command),
				onInstall: () => void model.actions.installGit(),
				onOpenDownload: model.actions.openGitDownload,
				onRedetect: () => void model.actions.redetect(),
			}}
			headerAction={<SettingsAiAssist tabId="environment" />}
			labels={model.labels}
			mirrors={model.status?.mirrors ?? null}
			mirrorsSection={SETTINGS_SECTION["environment-mirrors"]}
			networkSection={<ProxySettingsSection model={proxy} />}
			runtimeSection={SETTINGS_SECTION["environment-runtime"]}
			status={model.status}
			toolsSection={SETTINGS_SECTION["environment-tools"]}
			onReinstall={(kind) => void model.actions.reinstall(kind)}
		/>
	);
}
