import { PermissionsSettingsView as ThemePermissionsSettingsView } from "@vetta-org/theme-ui/settings";
import { SETTINGS_SECTION } from "../registry";
import { useExecutionModeSettingsModel } from "./useExecutionModeSettingsModel";
import type { PermissionsSettingsModel } from "./usePermissionsSettingsModel";

export function PermissionsSettingsView({ model }: { model: PermissionsSettingsModel }): JSX.Element {
	const execution = useExecutionModeSettingsModel();

	return (
		<ThemePermissionsSettingsView
			error={model.error}
			execution={{
				executionMode: execution.executionMode,
				onExecutionModeChange: (mode) => void execution.actions.changeExecutionMode(mode),
				sandboxUnavailableReason: execution.sandboxUnavailableReason,
				labels: execution.labels,
			}}
			executionSection={SETTINGS_SECTION["permissions-execution"]}
			labels={model.labels}
			section={SETTINGS_SECTION["permissions-system"]}
			onOpen={(id) => void model.actions.open(id as Parameters<typeof model.actions.open>[0])}
			items={model.items.map((item) => ({
				id: item.kind,
				title: item.title,
				description: item.description,
				hideStatus: item.hideStatus,
				status: model.snapshot ? model.snapshot[item.field] : "unknown",
			}))}
		/>
	);
}
