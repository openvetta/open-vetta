import { useAppIcon } from "@shared/hooks/useAppIcon";
import { useChatBackground } from "@shared/hooks/useChatBackground";
import { useColorThemes } from "@shared/hooks/useColorThemes";
import { useHeroOrnament } from "@shared/hooks/useHeroOrnament";
import { useLanguage } from "@shared/hooks/useLanguage";
import { useNewSessionTexture } from "@shared/hooks/useNewSessionTexture";
import { type OrnamentOption, useOrnamentOptions } from "@shared/hooks/useOrnamentOptions";
import { useTheme } from "@shared/hooks/useTheme";
import { useUiZoom } from "@shared/hooks/useUiZoom";
import { newSessionGithubStarVisibleAtom, pluginDecorAtom, type ThemeMode } from "@shared/store/atoms";
import { CHAT_BACKGROUND_CATALOG, type ChatBackgroundId } from "@shared/theme/chat-background";
import { NEW_SESSION_TEXTURE_CATALOG, type NewSessionTextureId } from "@shared/theme/new-session-texture";
import type { OrnamentId } from "@shared/theme/ornament";
import { type PluginBackground, type PluginDecorId, pluginBackgroundsFor } from "@shared/theme/plugin-decor";
import { useThemeRuntime } from "@shared/theme/runtime";
import { isThemePairingIntactAtom, restoreThemePairingAtom } from "@shared/theme/theme-pairing";
import type { ThemeDef } from "@shared/theme/tokens";
import { useAtom, useAtomValue, useSetAtom } from "jotai";
import { useMemo } from "react";
import { useTranslation } from "react-i18next";
import { APP_ICON_IDS, type AppIconChoice } from "@/shared/app-icon";
import { isAppearanceUiThemeEnabled } from "@/shared/feature-flags";
import type { LanguagePreference } from "@/shared/i18n/config";
import { UI_ZOOM_DEFAULT, UI_ZOOM_STEPS, uiZoomStepIndex } from "@/shared/ui-zoom";
import { APP_ICON_PREVIEWS } from "../app-icon-previews";
import defaultThemePreview from "../assets/default.webp";
import { SETTINGS_SECTION } from "../registry";
import { recordSettingsUsage } from "./recordSettingsUsage";

export interface AppearancePoint {
	x: number;
	y: number;
}

export interface AppearanceModeOption {
	hint: string;
	icon: string;
	label: string;
	value: ThemeMode;
}

export interface AppearanceLanguageOption {
	alt: string;
	native: string;
	value: LanguagePreference;
}

export interface AppearanceColorThemeOption extends ThemeDef {
	/** 主题来自哪个插件、是否只有一种明暗；内置主题没有。 */
	hint?: string;
}

export interface AppearanceUiThemeOption {
	active: boolean;
	disabled: boolean;
	hint: string;
	id: string;
	label: string;
	preview: string;
	unavailable: boolean;
}

export type AppearanceOrnamentOption = OrnamentOption;

export interface AppearanceChatBackgroundOption {
	hint: string;
	id: ChatBackgroundId | PluginDecorId;
	label: string;
	/** 插件随包的背景；内置的没有，按 id 找画法。 */
	pluginBackground?: PluginBackground;
}

export interface AppearanceTextureOption {
	active: boolean;
	hint: string;
	id: NewSessionTextureId | PluginDecorId;
	label: string;
	/** 插件随包的背景；内置的没有，按 id 找画法。 */
	pluginBackground?: PluginBackground;
}

export interface AppearanceAppIconOption {
	active: boolean;
	id: AppIconChoice;
	label: string;
	/** 图标来自哪个插件；内置图标没有。 */
	pluginName?: string;
	preview: string;
}

export interface AppearanceSettingsModel {
	actions: {
		changeLanguage: (language: LanguagePreference) => void;
		changeMode: (mode: ThemeMode, point: AppearancePoint) => void;
		changeThemeName: (id: string, point: AppearancePoint) => void;
		setAppIcon: (id: AppIconChoice) => void;
		selectUiTheme: (id: string) => void;
		setChatBackground: (id: ChatBackgroundId | PluginDecorId) => void;
		setOrnament: (id: OrnamentId | PluginDecorId) => void;
		setTexture: (id: NewSessionTextureId | PluginDecorId) => void;
		setGithubStarVisible: (visible: boolean) => void;
		setUiZoom: (factor: number) => void;
		resetUiZoom: () => void;
		/** 把背景、装饰件、气泡颜色与应用图标恢复成当前主题的默认搭配。 */
		restoreThemePairing: () => void;
	};
	activeUiThemeId: string;
	appIconOptions: AppearanceAppIconOption[];
	chatBackgroundId: ChatBackgroundId | PluginDecorId;
	chatBackgroundOptions: AppearanceChatBackgroundOption[];
	/** 新会话页右上角是否显示「给 Vetta 点 Star」。 */
	githubStarVisible: boolean;
	labels: {
		appIcon: { close: string; description: string };
		colorThemes: { close: string; description: string; viewMore: string };
		githubStarPrompt: string;
		githubStarPromptHint: string;
		/** 「新会话页装饰」这块合并区域的说明，点明装饰件与纹理只影响新会话页。 */
		newSessionDecorHint: string;
		newSessionDecorTitle: string;
		ornamentHint: string;
		themePairing: { intact: string; changed: string; restore: string };
		sections: {
			appIcon: string;
			language: string;
			mode: string;
			ornament: string;
			texture: string;
			theme: string;
			uiTheme: string;
			uiZoom: string;
		};
		textureHint: string;
		uiZoomReset: string;
		uiZoomSliderLabel: string;
		title: string;
	};
	/** 用户语言偏好（含 system），用于选择器高亮。 */
	language: LanguagePreference;
	languages: AppearanceLanguageOption[];
	mode: ThemeMode;
	modeOptions: AppearanceModeOption[];
	ornamentId: OrnamentId | PluginDecorId;
	ornamentOptions: AppearanceOrnamentOption[];
	/** 是否展示「界面主题」区段（`VETTA_SHOW_UI_THEME=true`） */
	showUiTheme: boolean;
	textureId: NewSessionTextureId | PluginDecorId;
	textureOptions: AppearanceTextureOption[];
	themeName: string;
	/** 当前主题的搭配是否原样在用；主题没有搭配时为 null。 */
	themePairing: "changed" | "intact" | null;
	themes: AppearanceColorThemeOption[];
	uiThemes: AppearanceUiThemeOption[];
	uiZoom: { default: number; factor: number; stepIndex: number; steps: readonly number[] };
}

type AppearanceSettingsActions = AppearanceSettingsModel["actions"];

const MODE_OPTIONS = [
	{
		value: "light",
		labelKey: "themeLight",
		icon: "icon-[mdi--white-balance-sunny]",
		hintKey: "appearanceLightHint",
	},
	{
		value: "dark",
		labelKey: "themeDark",
		icon: "icon-[mdi--moon-waning-crescent]",
		hintKey: "appearanceDarkHint",
	},
	{
		value: "auto",
		labelKey: "themeSystem",
		icon: "icon-[mdi--theme-light-dark]",
		hintKey: "appearanceAutoHint",
	},
] as const satisfies ReadonlyArray<{
	hintKey: "appearanceAutoHint" | "appearanceDarkHint" | "appearanceLightHint";
	icon: string;
	labelKey: "themeDark" | "themeLight" | "themeSystem";
	value: ThemeMode;
}>;

/** 固定语言名（语种自称，非 UI chrome 文案）；system 项 label 由 i18n 注入。 */
const FIXED_LANGUAGE_OPTIONS: ReadonlyArray<{
	value: Exclude<LanguagePreference, "system">;
	native: string;
	alt: string;
}> = [
	{ value: "zh", native: "中文", alt: "Chinese" },
	{ value: "en", native: "English", alt: "英文" },
];

const UI_THEME_OPTIONS = [
	{
		id: "default",
		labelKey: "uiThemeDefault",
		hintKey: "uiThemeDefaultHint",
		preview: defaultThemePreview,
	},
] as const;

export function useAppearanceSettingsModel(): AppearanceSettingsModel {
	const { mode, themeName, setMode, setThemeName } = useTheme();
	const { activeThemeId, availableThemes, selectTheme, status: themeRuntimeStatus } = useThemeRuntime();
	const { languagePreference, setLanguage } = useLanguage();
	const { factor: uiZoomFactor, setFactor: setUiZoomFactor, reset: resetUiZoom } = useUiZoom();
	const { ornament, setOrnament } = useHeroOrnament();
	const ornamentOptions = useOrnamentOptions();
	const { texture, setTexture } = useNewSessionTexture();
	const decor = useAtomValue(pluginDecorAtom);
	const [githubStarVisible, setGithubStarVisible] = useAtom(newSessionGithubStarVisibleAtom);
	const { background: chatBackground, setBackground } = useChatBackground();
	const { iconId: appIconId, setIcon: setAppIcon } = useAppIcon();
	const { t } = useTranslation("settings");

	const languages = useMemo<AppearanceLanguageOption[]>(
		() => [
			{
				value: "system",
				native: t("languageSystem"),
				alt: t("languageSystemAlt"),
			},
			...FIXED_LANGUAGE_OPTIONS,
		],
		[t],
	);

	const modeOptions = useMemo<AppearanceModeOption[]>(
		() =>
			MODE_OPTIONS.map((option) => ({
				value: option.value,
				label: t(option.labelKey),
				icon: option.icon,
				hint: t(option.hintKey),
			})),
		[t],
	);

	const uiThemes = useMemo<AppearanceUiThemeOption[]>(
		() =>
			UI_THEME_OPTIONS.map((theme) => {
				const unavailable =
					theme.id !== "default" &&
					themeRuntimeStatus !== "loading" &&
					!availableThemes.some((availableTheme) => availableTheme.id === theme.id);
				return {
					id: theme.id,
					active: activeThemeId === theme.id,
					disabled: themeRuntimeStatus === "loading" || unavailable,
					label: t(theme.labelKey),
					hint: unavailable ? t("uiThemeUnavailable") : t(theme.hintKey),
					preview: theme.preview,
					unavailable,
				};
			}),
		[activeThemeId, availableThemes, t, themeRuntimeStatus],
	);

	const appIconOptions = useMemo<AppearanceAppIconOption[]>(
		() => [
			...APP_ICON_IDS.map((id) => ({
				id,
				active: appIconId === id,
				label: t(`appIcon_${id}`),
				preview: APP_ICON_PREVIEWS[id],
			})),
			...(decor?.appIcons ?? []).map(({ id, image, label, pluginName }) => ({
				id,
				active: appIconId === id,
				label,
				pluginName,
				preview: image,
			})),
		],
		[appIconId, decor, t],
	);

	const chatBackgroundOptions = useMemo<AppearanceChatBackgroundOption[]>(
		() => [
			...CHAT_BACKGROUND_CATALOG.map((entry) => ({
				id: entry.id,
				label: t(entry.labelKey),
				hint: t(entry.hintKey),
			})),
			...(pluginBackgroundsFor(decor, "chat") ?? []).map((item) => ({
				id: item.id,
				label: item.label,
				hint: item.pluginName,
				pluginBackground: item,
			})),
		],
		[decor, t],
	);

	const textureOptions = useMemo<AppearanceTextureOption[]>(
		() => [
			...NEW_SESSION_TEXTURE_CATALOG.map((entry) => ({
				id: entry.id,
				active: texture.id === entry.id,
				label: t(entry.labelKey),
				hint: t(entry.hintKey),
			})),
			...(pluginBackgroundsFor(decor, "new-session") ?? []).map((item) => ({
				id: item.id,
				active: texture.id === item.id,
				label: item.label,
				hint: item.pluginName,
				pluginBackground: item,
			})),
		],
		[decor, t, texture.id],
	);

	const colorThemes = useColorThemes();
	const themes = useMemo<AppearanceColorThemeOption[]>(
		() =>
			colorThemes.map((theme) => {
				if (!theme.pluginName) return theme;
				const modeHint =
					theme.onlyMode && t(theme.onlyMode === "dark" ? "colorThemeDarkOnly" : "colorThemeLightOnly");
				const pairingHint = theme.pairing && t("colorThemePairing.hint");
				return { ...theme, hint: [theme.pluginName, modeHint, pairingHint].filter(Boolean).join(" · ") };
			}),
		[colorThemes, t],
	);

	const pairing = colorThemes.find((theme) => theme.id === themeName)?.pairing;
	const isPairingIntact = useAtomValue(isThemePairingIntactAtom);
	const restorePairing = useSetAtom(restoreThemePairingAtom);

	const labels = useMemo(
		() => ({
			appIcon: { close: t("appIconPicker.close"), description: t("appIconPicker.description") },
			colorThemes: {
				close: t("colorThemePicker.close"),
				description: t("colorThemePicker.description"),
				viewMore: t("colorThemePicker.viewMore"),
			},
			themePairing: {
				intact: t("colorThemePairing.intact"),
				changed: t("colorThemePairing.changed"),
				restore: t("colorThemePairing.restore"),
			},
			githubStarPrompt: t("githubStarPrompt"),
			githubStarPromptHint: t("githubStarPromptHint"),
			newSessionDecorHint: t("newSessionDecorHint"),
			newSessionDecorTitle: t("newSessionDecorTitle"),
			ornamentHint: t("ornamentHint"),
			sections: {
				appIcon: t(SETTINGS_SECTION["appearance-app-icon"].titleKey),
				language: t(SETTINGS_SECTION["appearance-language"].titleKey),
				mode: t(SETTINGS_SECTION["appearance-mode"].titleKey),
				ornament: t(SETTINGS_SECTION["appearance-ornament"].titleKey),
				texture: t(SETTINGS_SECTION["appearance-texture"].titleKey),
				theme: t(SETTINGS_SECTION["appearance-theme"].titleKey),
				uiTheme: t(SETTINGS_SECTION["appearance-ui-theme"].titleKey),
				uiZoom: t(SETTINGS_SECTION["appearance-ui-zoom"].titleKey),
			},
			textureHint: t("textureHint"),
			uiZoomReset: t("uiZoomReset"),
			uiZoomSliderLabel: t("uiZoomSliderLabel"),
			title: t("appearanceTitle"),
		}),
		[t],
	);
	const actions = useMemo<AppearanceSettingsActions>(
		() => ({
			changeLanguage: (nextLanguage) => {
				void setLanguage(nextLanguage);
				recordSettingsUsage({ tab: "appearance", action: "changed", target: "language", value: nextLanguage });
			},
			changeMode: (nextMode, point) => {
				void setMode(nextMode, point);
				recordSettingsUsage({ tab: "appearance", action: "changed", target: "mode", value: nextMode });
			},
			changeThemeName: (id, point) => {
				setThemeName(id, point);
				recordSettingsUsage({ tab: "appearance", action: "changed", target: "color-theme", value: id });
			},
			setAppIcon: (id) => {
				setAppIcon(id);
				recordSettingsUsage({ tab: "appearance", action: "changed", target: "app-icon", value: id });
			},
			selectUiTheme: (id) => {
				void selectTheme(id);
				recordSettingsUsage({ tab: "appearance", action: "selected", target: "ui-theme", value: id });
			},
			setChatBackground: (id) => {
				setBackground(id);
				recordSettingsUsage({ tab: "appearance", action: "changed", target: "chat-background", value: id });
			},
			setOrnament: (id) => {
				setOrnament(id);
				recordSettingsUsage({ tab: "appearance", action: "changed", target: "ornament", value: id });
			},
			setTexture: (id) => {
				setTexture(id);
				recordSettingsUsage({ tab: "appearance", action: "changed", target: "new-session-texture", value: id });
			},
			setGithubStarVisible: (visible) => {
				setGithubStarVisible(visible);
				recordSettingsUsage({
					tab: "appearance",
					action: "changed",
					target: "github-star",
					value: String(visible),
				});
			},
			setUiZoom: (factor) => {
				setUiZoomFactor(factor);
			},
			resetUiZoom: () => {
				resetUiZoom();
				recordSettingsUsage({ tab: "appearance", action: "changed", target: "ui-zoom", value: "reset" });
			},
			restoreThemePairing: () => {
				if (!pairing) return;
				restorePairing(pairing);
				recordSettingsUsage({ tab: "appearance", action: "changed", target: "theme-pairing", value: "reset" });
			},
		}),
		[
			pairing,
			resetUiZoom,
			restorePairing,
			selectTheme,
			setAppIcon,
			setBackground,
			setGithubStarVisible,
			setLanguage,
			setMode,
			setOrnament,
			setTexture,
			setThemeName,
			setUiZoomFactor,
		],
	);

	return {
		actions,
		activeUiThemeId: activeThemeId,
		appIconOptions,
		chatBackgroundId: chatBackground.id,
		chatBackgroundOptions,
		githubStarVisible,
		labels,
		language: languagePreference,
		languages,
		mode,
		modeOptions,
		ornamentId: ornament.id,
		ornamentOptions,
		showUiTheme: isAppearanceUiThemeEnabled(),
		textureId: texture.id,
		textureOptions,
		themeName,
		themePairing: pairing ? (isPairingIntact(pairing) ? "intact" : "changed") : null,
		themes,
		uiThemes,
		uiZoom: {
			default: UI_ZOOM_DEFAULT,
			factor: uiZoomFactor,
			stepIndex: uiZoomStepIndex(uiZoomFactor),
			steps: UI_ZOOM_STEPS,
		},
	};
}
