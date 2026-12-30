import { Button } from "@shared/components/ui/button";
import { Popover, PopoverBubbleContent, PopoverTrigger } from "@shared/components/ui/popover";
import { SELECT_TRIGGER_CLASS } from "@vetta-org/ui";
import { StepSlider } from "@shared/components/ui/step-slider";
import { Switch } from "@shared/components/ui/switch";
import { cn } from "@shared/lib/utils";
import { memo, useEffect, useRef, useState } from "react";
import themeLock from "../assets/theme-lock.webp";
import { SETTINGS_SECTION } from "../registry";
import { MotionSelect, SettingHeading, SettingRow, SettingSection } from "@vetta-org/theme-ui/settings";
import { AppIconPicker } from "./AppIconPicker";
import { ChatAppearanceSettings } from "./ChatAppearanceSettings";
import { ColorThemePicker } from "./ColorThemePicker";
import { SessionLayoutSetting } from "./SessionLayoutSetting";
import { DecorPicker, OrnamentCard, TextureCard } from "./DecorPicker";
import type {
	AppearanceLanguageOption,
	AppearanceModeOption,
	AppearanceSettingsModel,
	AppearanceUiThemeOption,
} from "./useAppearanceSettingsModel";

type ThemeMode = AppearanceModeOption["value"];
type SelectionPoint = { x: number; y: number };

/** 松手后才应用：拖动时只改本地预览档位，避免整个界面跟着手实时重排。 */
function UiZoomControl({ model }: { model: AppearanceSettingsModel }): JSX.Element {
	const { factor, stepIndex, steps } = model.uiZoom;
	const [draftIndex, setDraftIndex] = useState<number>();
	// 主进程确认的档位变了（快捷键、恢复默认），丢掉残留的预览。
	useEffect(() => setDraftIndex(undefined), [stepIndex]);
	const percent = (value: number) => `${Math.round(value * 100)}%`;
	const shownIndex = draftIndex ?? stepIndex;
	const commit = (index: number) => {
		setDraftIndex(undefined);
		const next = steps[index];
		if (next !== undefined && next !== factor) model.actions.setUiZoom(next);
	};
	return (
		<StepSlider
			labels={steps.map(percent)}
			index={shownIndex}
			showTicks
			fullWidth
			aria-label={model.labels.uiZoomSliderLabel}
			aria-valuetext={percent(steps[shownIndex] ?? factor)}
			onIndexChange={setDraftIndex}
			onIndexCommit={commit}
			onCancel={() => setDraftIndex(undefined)}
		/>
	);
}

/** 界面大小：设置项右侧只放当前百分比，点开玻璃气泡（与 Tooltip 同一套外观）再拖滑块 / 恢复默认。 */
function UiZoomPopover({ model }: { model: AppearanceSettingsModel }): JSX.Element {
	const { factor, default: defaultFactor } = model.uiZoom;
	return (
		<Popover>
			<PopoverTrigger asChild>
				<button
					type="button"
					// 与 Select / MotionSelect 触发器同源（SELECT_TRIGGER_CLASS），只是弹出的是滑块气泡
					className={cn(
						"flex h-8 items-center justify-between gap-1.5 rounded-lg px-2.5 text-[12px] font-medium whitespace-nowrap text-foreground outline-none transition-colors",
						SELECT_TRIGGER_CLASS,
					)}
				>
					<span className="min-w-0 flex-1 truncate text-left tabular-nums">{Math.round(factor * 100)}%</span>
					<span className="icon-[mdi--chevron-down] ml-auto h-4 w-4 shrink-0 text-muted-foreground" />
				</button>
			</PopoverTrigger>
			<PopoverBubbleContent variant="glass" side="bottom" align="end" surfaceOpacity={0.95} className="w-[340px] p-3">
				<div className="flex items-center gap-2">
					<div className="min-w-0 flex-1">
						<UiZoomControl model={model} />
					</div>
					<Button
						variant="ghost"
						size="icon-xs"
						title={model.labels.uiZoomReset}
						aria-label={model.labels.uiZoomReset}
						disabled={factor === defaultFactor}
						onClick={model.actions.resetUiZoom}
					>
						<span aria-hidden className="icon-[solar--restart-linear] h-3.5 w-3.5" />
					</Button>
				</div>
			</PopoverBubbleContent>
		</Popover>
	);
}

function languageOptionLabel(option: AppearanceLanguageOption): JSX.Element {
	return (
		<span className="flex min-w-0 items-center gap-1.5">
			<span
				className={cn(
					option.value === "system" ? "icon-[mdi--monitor]" : "icon-[mdi--translate]",
					"h-4 w-4 shrink-0 text-muted-foreground",
				)}
			/>
			<span className="min-w-0 truncate">
				<span className="font-medium text-foreground">{option.native}</span>
				<span className="ml-1.5 text-[11px] font-normal text-muted-foreground">{option.alt}</span>
			</span>
		</span>
	);
}

const LanguageSelect = memo(function LanguageSelect({
	language,
	languages,
	onSelect,
}: {
	language: string;
	languages: AppearanceLanguageOption[];
	onSelect: (lang: AppearanceLanguageOption["value"]) => void;
}): JSX.Element {
	return (
		<MotionSelect
			value={language}
			onValueChange={(next) => onSelect(next as AppearanceLanguageOption["value"])}
			options={languages.map((option) => ({
				value: option.value,
				label: languageOptionLabel(option),
			}))}
		/>
	);
});

function SelectionCheckBadge(): JSX.Element {
	return (
		<span className="absolute right-2 top-2 flex h-5 w-5 items-center justify-center rounded-full bg-background shadow-sm">
			<span className="icon-[mdi--check] h-3.5 w-3.5 text-primary" />
		</span>
	);
}

/**
 * 选中态只改 border 颜色（1px），不要叠 ring——border + ring-inset 会叠成约 2px 双线。
 * 与 ImChannelCard 等设置页一致：idle/active 都走同一根 border。
 */
const SELECTION_ACTIVE = "border-primary/50 bg-primary/10";
const SELECTION_IDLE = "border-border/60 hover:border-primary/40 hover:bg-accent/40";

/**
 * 外观模式：与语言同款下拉。主题切换的扩散动画需要点击坐标，下拉选项在浮层里、
 * 选中回调不带事件，所以在窗口层记下最近一次按下的位置。
 */
function ModeSelect({
	mode,
	options,
	onSelect,
}: {
	mode: ThemeMode;
	options: AppearanceModeOption[];
	onSelect: (value: ThemeMode, point: SelectionPoint) => void;
}): JSX.Element {
	const lastPoint = useRef<SelectionPoint>({ x: 0, y: 0 });
	useEffect(() => {
		const record = (event: PointerEvent) => {
			lastPoint.current = { x: event.clientX, y: event.clientY };
		};
		window.addEventListener("pointerdown", record, true);
		return () => window.removeEventListener("pointerdown", record, true);
	}, []);
	return (
		<MotionSelect
			value={mode}
			onValueChange={(next) => onSelect(next as ThemeMode, lastPoint.current)}
			options={options.map((option) => ({
				value: option.value,
				label: (
					<span className="flex min-w-0 items-center gap-1.5">
						<span className={cn(option.icon, "h-4 w-4 shrink-0 text-muted-foreground")} />
						<span className="truncate">{option.label}</span>
					</span>
				),
			}))}
		/>
	);
}

const UiThemeCard = memo(function UiThemeCard({
	active,
	disabled,
	hint,
	id,
	label,
	onSelect,
	preview,
	unavailable,
}: AppearanceUiThemeOption & {
	onSelect: (id: string) => void;
}): JSX.Element {
	return (
		<button
			type="button"
			disabled={disabled}
			onClick={() => onSelect(id)}
			className={cn(
				"group relative rounded-xl border bg-card text-left transition-colors [contain:layout_style_paint]",
				active ? SELECTION_ACTIVE : SELECTION_IDLE,
				disabled && "cursor-not-allowed",
			)}
		>
			<div className="overflow-hidden rounded-xl">
				<div className="relative aspect-[16/9] overflow-hidden border-b border-border/50">
					<img src={preview} alt="" className={cn("h-full w-full object-cover", disabled && "opacity-50")} />
					{unavailable ? (
						<span className="absolute inset-0 flex items-center justify-center">
							<img src={themeLock} alt="" className="h-14 w-auto object-contain" />
						</span>
					) : null}
				</div>
				<div className="px-3.5 pb-3 pt-3">
					<div className="text-[13px] font-medium text-card-foreground">{label}</div>
					<div className="mt-1 text-[11px] text-muted-foreground">{hint}</div>
				</div>
			</div>
			{active && !unavailable && <SelectionCheckBadge />}
		</button>
	);
});

export function AppearanceSettingsView({ model }: { model: AppearanceSettingsModel }): JSX.Element {
	return (
		<div className="mx-auto w-full max-w-[680px] px-8 pt-2 pb-4">
			{/* 语言 / 外观模式 / 界面大小 / 默认会话布局 / 应用图标：同一张卡片里的五行；后四个分区锚点挂在各自行的包裹层上，供设置搜索定位。 */}
			<div className="mb-10">
				<SettingSection title="" section={SETTINGS_SECTION["appearance-language"]}>
					<SettingRow title={model.labels.sections.language}>
						<LanguageSelect language={model.language} languages={model.languages} onSelect={model.actions.changeLanguage} />
					</SettingRow>
					<div id={SETTINGS_SECTION["appearance-mode"].id} data-setting-section-id={SETTINGS_SECTION["appearance-mode"].id}>
						<SettingRow title={model.labels.sections.mode}>
							<ModeSelect mode={model.mode} options={model.modeOptions} onSelect={model.actions.changeMode} />
						</SettingRow>
					</div>
					<div id={SETTINGS_SECTION["appearance-ui-zoom"].id} data-setting-section-id={SETTINGS_SECTION["appearance-ui-zoom"].id}>
						<SettingRow title={model.labels.sections.uiZoom}>
							<UiZoomPopover model={model} />
						</SettingRow>
					</div>
					<SessionLayoutSetting />
					<div id={SETTINGS_SECTION["appearance-app-icon"].id} data-setting-section-id={SETTINGS_SECTION["appearance-app-icon"].id}>
						<SettingRow title={model.labels.sections.appIcon} border={false}>
							<AppIconPicker
								options={model.appIconOptions}
								labels={{ title: model.labels.sections.appIcon, ...model.labels.appIcon }}
								onSelect={model.actions.setAppIcon}
							/>
						</SettingRow>
					</div>
				</SettingSection>
			</div>

			{model.showUiTheme && (
				<div className="mb-10">
					<SettingHeading title={model.labels.sections.uiTheme} section={SETTINGS_SECTION["appearance-ui-theme"]} className="mb-4" />
					<div className="grid grid-cols-[repeat(auto-fill,minmax(240px,1fr))] gap-4">
						{model.uiThemes.map((theme) => (
							<UiThemeCard key={theme.id} {...theme} onSelect={model.actions.selectUiTheme} />
						))}
					</div>
				</div>
			)}

			{model.activeUiThemeId === "default" && (
				<div className="mb-10">
					<SettingHeading title={model.labels.sections.theme} section={SETTINGS_SECTION["appearance-theme"]} className="mb-4" />
					<ColorThemePicker
						themes={model.themes}
						activeId={model.themeName}
						labels={{ title: model.labels.sections.theme, ...model.labels.colorThemes }}
						onSelect={model.actions.changeThemeName}
					/>
					{model.themePairing && (
						// 高度固定：恢复按钮出现和消失时，下面的设置项不跟着跳。
						<div className="mt-4 flex min-h-8 items-center justify-between gap-4">
							<p className="text-[12px] text-muted-foreground">{model.labels.themePairing[model.themePairing]}</p>
							{model.themePairing === "changed" && (
								<Button variant="secondary" size="sm" onClick={model.actions.restoreThemePairing}>
									{model.labels.themePairing.restore}
								</Button>
							)}
						</div>
					)}
				</div>
			)}

			<div className="mb-10">
				<ChatAppearanceSettings
					chatBackgroundId={model.chatBackgroundId}
					chatBackgroundOptions={model.chatBackgroundOptions}
					onBackgroundChange={model.actions.setChatBackground}
				/>
			</div>

			{/* 新会话页装饰：装饰件与纹理两个设置项，点开舞台挑选；两项都只影响新会话页。 */}
			<div className="mb-10">
				<SettingSection
					title={model.labels.newSessionDecorTitle}
					section={SETTINGS_SECTION["appearance-ornament"]}
					description={model.labels.newSessionDecorHint}
				>
					<SettingRow title={model.labels.sections.ornament} description={model.labels.ornamentHint}>
						<DecorPicker
							active={model.ornamentOptions.find((option) => option.active)?.label}
							labels={{ title: model.labels.sections.ornament, ...model.labels.colorThemes }}
						>
							{model.ornamentOptions.map((option) => (
								<OrnamentCard key={option.id} {...option} onSelect={model.actions.setOrnament} />
							))}
						</DecorPicker>
					</SettingRow>
					<div id={SETTINGS_SECTION["appearance-texture"].id} data-setting-section-id={SETTINGS_SECTION["appearance-texture"].id}>
						<SettingRow title={model.labels.sections.texture} description={model.labels.textureHint}>
							<DecorPicker
								active={model.textureOptions.find((option) => option.active)?.label}
								labels={{ title: model.labels.sections.texture, ...model.labels.colorThemes }}
							>
								{model.textureOptions.map((option) => (
									<TextureCard key={option.id} {...option} onSelect={model.actions.setTexture} />
								))}
							</DecorPicker>
						</SettingRow>
					</div>
					<SettingRow
						title={model.labels.githubStarPrompt}
						description={model.labels.githubStarPromptHint}
						border={false}
					>
						<Switch checked={model.githubStarVisible} onCheckedChange={model.actions.setGithubStarVisible} />
					</SettingRow>
				</SettingSection>
			</div>
		</div>
	);
}
