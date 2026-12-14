import { useColorThemes } from "@shared/hooks/useColorThemes";
import { previewPalette } from "@shared/theme/themes";
import { AppearanceActionPickerView } from "@vetta-org/theme-ui/action-approval/AppearanceActionPickerView";
import type { AppearanceModeOption, AppearanceThemeMode, AppearanceThemePreview } from "@vetta-org/theme-ui/action-approval";
import { useMemo } from "react";
import { useTranslation } from "react-i18next";

export function AppearanceActionPicker({
	mode,
	themeId,
	onModeChange,
	onThemeChange,
}: {
	mode: AppearanceThemeMode;
	themeId: string;
	onModeChange: (mode: AppearanceThemeMode) => void;
	onThemeChange: (themeId: string) => void;
}): JSX.Element {
	const { t } = useTranslation("settings");
	const colorThemes = useColorThemes();

	const modes = useMemo<AppearanceModeOption[]>(
		() => [
			{ value: "light", label: t("themeLight"), icon: "icon-[mdi--white-balance-sunny]", hint: t("appearanceLightHint") },
			{ value: "dark", label: t("themeDark"), icon: "icon-[mdi--moon-waning-crescent]", hint: t("appearanceDarkHint") },
			{ value: "auto", label: t("themeSystem"), icon: "icon-[mdi--theme-light-dark]", hint: t("appearanceAutoHint") },
		],
		[t],
	);

	const themes = useMemo<AppearanceThemePreview[]>(
		() =>
			colorThemes.map((theme) => {
				const palette = previewPalette(theme);
				return {
					id: theme.id,
					label: theme.label,
					dark: {
						primary: palette.primary,
						accent: palette.accent,
						ring: palette.ring,
						chart1: palette.chart1,
						chart2: palette.chart2,
						background: palette.background,
						card: palette.card,
						border: palette.border,
						destructive: palette.destructive,
						foreground: palette.foreground,
						mutedForeground: palette.mutedForeground,
					},
				};
			}),
		[colorThemes],
	);

	const labels = useMemo(
		() => ({
			modeSection: t("section_appearance-mode"),
			themeSection: t("section_appearance-theme"),
		}),
		[t],
	);

	return (
		<AppearanceActionPickerView
			mode={mode}
			themeId={themeId}
			themes={themes}
			modes={modes}
			labels={labels}
			onModeChange={onModeChange}
			onThemeChange={onThemeChange}
		/>
	);
}
