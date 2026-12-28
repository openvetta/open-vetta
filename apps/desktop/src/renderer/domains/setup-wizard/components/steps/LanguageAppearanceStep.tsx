import { useColorThemes } from "@shared/hooks/useColorThemes";
import { useLanguage } from "@shared/hooks/useLanguage";
import { useTheme } from "@shared/hooks/useTheme";
import { cn } from "@shared/lib/utils";
import type { ThemeMode } from "@shared/store/atoms";
import { previewPalette } from "@shared/theme/themes";
import type { ThemeDef } from "@shared/theme/tokens";
import { SegmentedControl } from "@vetta-org/theme-ui/shared";
import { memo, type ReactNode, useCallback } from "react";
import { useTranslation } from "react-i18next";
import type { LanguagePreference } from "@/shared/i18n/config";
import { StepHeading } from "../StepHeading";

/** 引导页里换色直接生效，不做整窗的圆形揭示动画，连着试几款也不卡。 */
const INSTANT = { animate: false } as const;

/** 主题预览：主题自己的底色上放几块扁平色块，全是纯色矩形，没有渐变、模糊和阴影。 */
const ThemeSwatch = memo(function ThemeSwatch({
	active,
	onSelect,
	theme,
}: {
	active: boolean;
	onSelect: (id: string) => void;
	theme: ThemeDef;
}): JSX.Element {
	const palette = previewPalette(theme);
	return (
		<button
			type="button"
			aria-pressed={active}
			onClick={() => onSelect(theme.id)}
			className="group flex min-w-0 flex-col gap-2 text-left outline-none [contain:layout_style]"
		>
			<span
				aria-hidden
				className={cn(
					// 选中描边与外观设置页一致：隔一圈底色描一道蓝边，不跟随正在挑选的主题色。
					"flex h-14 w-full items-end gap-1.5 overflow-hidden rounded-lg p-2.5 ring-1 ring-border/50",
					active
						? "ring-2 ring-blue-500 ring-offset-2 ring-offset-background"
						: "group-hover:ring-border group-focus-visible:ring-ring",
				)}
				style={{ background: palette.background }}
			>
				<span className="h-full flex-1 rounded-[3px]" style={{ background: palette.primary }} />
				<span className="h-2/3 flex-1 rounded-[3px]" style={{ background: palette.chart2 }} />
				<span className="h-1/3 flex-1 rounded-[3px]" style={{ background: palette.mutedForeground }} />
			</span>
			<span
				className={cn("truncate text-[12px]", active ? "font-medium text-foreground" : "text-muted-foreground")}
			>
				{theme.label}
			</span>
		</button>
	);
});

function SettingRow({ children, label }: { children: ReactNode; label: string }): JSX.Element {
	return (
		<div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2">
			<h3 className="text-[14px] font-medium text-foreground">{label}</h3>
			{children}
		</div>
	);
}

export function LanguageAppearanceStep(): JSX.Element {
	const { t } = useTranslation(["common", "settings"]);
	const { languagePreference, setLanguage } = useLanguage();
	const { mode, themeName, setMode, setThemeName } = useTheme();
	const themes = useColorThemes();
	const selectTheme = useCallback((id: string) => setThemeName(id, INSTANT), [setThemeName]);

	return (
		<div className="flex flex-col gap-9">
			<StepHeading
				title={t("setupWizard.languageAppearance.title")}
				subtitle={t("setupWizard.languageAppearance.subtitle")}
			/>
			<div className="flex flex-col gap-6">
				<SettingRow label={t("setupWizard.languageAppearance.language")}>
					<SegmentedControl<LanguagePreference>
						items={[
							{ key: "system", label: t("settings:languageSystem") },
							// 语言用自己的文字称呼自己，不翻译。
							{ key: "zh", label: "中文" },
							{ key: "en", label: "English" },
						]}
						value={languagePreference}
						onChange={(value) => void setLanguage(value)}
					/>
				</SettingRow>
				<SettingRow label={t("setupWizard.languageAppearance.appearance")}>
					<SegmentedControl<ThemeMode>
						items={[
							{ key: "light", label: t("settings:themeLight"), icon: "icon-[solar--sun-linear]" },
							{ key: "dark", label: t("settings:themeDark"), icon: "icon-[solar--moon-linear]" },
							{ key: "auto", label: t("settings:themeSystem"), icon: "icon-[solar--monitor-linear]" },
						]}
						value={mode}
						onChange={(value) => void setMode(value, INSTANT)}
					/>
				</SettingRow>
			</div>
			<section>
				<h3 className="mb-4 text-[14px] font-medium text-foreground">{t("setupWizard.languageAppearance.theme")}</h3>
				<div className="grid grid-cols-[repeat(auto-fill,minmax(104px,1fr))] gap-x-4 gap-y-5">
					{themes.map((theme) => (
						<ThemeSwatch key={theme.id} theme={theme} active={themeName === theme.id} onSelect={selectTheme} />
					))}
				</div>
			</section>
		</div>
	);
}
