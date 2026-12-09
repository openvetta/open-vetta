import type { JSX, ReactNode } from "react";
import { SettingRow, SettingSection, type SettingSectionMeta } from "./SettingChrome";

export interface ShortcutActionRowView {
	readonly id: string;
	readonly label: string;
	readonly description: string;
	readonly recorder: ReactNode;
}

export interface ShortcutsSettingsViewProps {
	readonly shortcutHint: string;
	readonly globalSection: SettingSectionMeta;
	readonly globalSectionTitle?: string;
	readonly shortcutActions: readonly ShortcutActionRowView[];
}

export function ShortcutsSettingsView({
	shortcutHint,
	globalSection,
	globalSectionTitle,
	shortcutActions,
}: ShortcutsSettingsViewProps): JSX.Element {
	return (
		<div className="mx-auto w-full max-w-[680px] px-8 pt-2 pb-4">

			<SettingSection section={globalSection} title={globalSectionTitle}>
				{shortcutActions.map((action, idx) => (
					<SettingRow
						key={action.id}
						title={action.label}
						description={action.description}
						border={idx < shortcutActions.length - 1}
					>
						{action.recorder}
					</SettingRow>
				))}
			</SettingSection>

			<p className="mt-4 text-[12px] leading-relaxed text-muted-foreground/50">{shortcutHint}</p>
		</div>
	);
}
