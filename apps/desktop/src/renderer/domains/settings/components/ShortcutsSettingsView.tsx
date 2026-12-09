import { ShortcutsSettingsView as ThemeShortcutsSettingsView } from "@vetta-org/theme-ui/settings";
import { ButtonGroup, ButtonGroupItem } from "@vetta-org/ui/button-group";
import { chromeButtonGroupVariant } from "@vetta-org/theme-ui/shared";
import { SETTINGS_SECTION } from "../registry";
import { ShortcutRecorder } from "./ShortcutRecorder";
import { useSettingsPageHeader } from "./useSettingsPageHeader";
import type { ShortcutsSettingsModel } from "./useShortcutsSettingsModel";

export function ShortcutsSettingsView({ model }: { model: ShortcutsSettingsModel }): JSX.Element {
	useSettingsPageHeader({
		title: model.title,
		action: (
			<ButtonGroup blur={false} variant={chromeButtonGroupVariant}>
				<ButtonGroupItem
					label={model.resetAllLabel}
					icon={<span className="icon-[mdi--restore] size-3.5" aria-hidden="true" />}
					onClick={model.onResetAll}
				/>
			</ButtonGroup>
		),
	});

	return (
		<ThemeShortcutsSettingsView
			shortcutHint={model.shortcutHint}
			globalSection={SETTINGS_SECTION["shortcuts-global"]}
			globalSectionTitle={model.globalSectionTitle}
			shortcutActions={model.shortcutActions.map((action) => ({
				id: action.id,
				label: action.label,
				description: action.description,
				recorder: (
					<ShortcutRecorder
						value={action.effectiveShortcut}
						onChange={(shortcut) => model.onShortcutChange(action.id, shortcut)}
						onReset={() => model.onShortcutReset(action.id)}
						isDefault={action.isDefault}
						placeholder={model.shortcutPlaceholder}
						resetLabel={model.resetLabel}
					/>
				),
			}))}
		/>
	);
}
