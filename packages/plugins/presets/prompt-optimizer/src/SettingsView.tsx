import { ModelPicker, useTranslation } from "@vetta-org/plugin-sdk";
import { SegmentedControl, SettingRow, SettingSection } from "@vetta-org/theme-ui/plugin-ui";
import { Button, INPUT_FILL_CLASS, Input, Stepper, TEXTAREA_FILL_CLASS, cn } from "@vetta-org/ui";
import { type JSX, useCallback, useEffect, useRef, useState } from "react";
import {
	type OptimizeMode,
	type OptimizePreset,
	type OptimizerSettings,
	RESULT_COUNT_MAX,
	RESULT_COUNT_MIN,
	loadSettings,
	saveSettings,
} from "./settings";

/** 改动后多久写盘：边打字边存，但不必每个字都写一次。 */
const SAVE_DELAY_MS = 400;

function newPresetId(): string {
	return `preset-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
}

function PresetEditor({
	preset,
	onChange,
	onRemove,
}: {
	readonly preset: OptimizePreset;
	readonly onChange: (next: OptimizePreset) => void;
	readonly onRemove: () => void;
}): JSX.Element {
	const { t } = useTranslation();
	return (
		<li className="flex flex-col gap-2 rounded-xl bg-muted/40 p-3">
			<div className="flex items-center gap-2">
				<Input
					value={preset.name}
					onChange={(event) => onChange({ ...preset, name: event.target.value })}
					placeholder={t("settings.presetNamePlaceholder")}
					aria-label={t("settings.presetName")}
					className={cn(INPUT_FILL_CLASS, "h-8 flex-1")}
				/>
				<Button
					type="button"
					variant="ghost"
					size="icon-sm"
					title={t("settings.removePreset")}
					aria-label={t("settings.removePreset")}
					onClick={onRemove}
				>
					<span className="icon-[solar--trash-bin-minimalistic-linear] size-4" />
				</Button>
			</div>
			<textarea
				value={preset.instruction}
				onChange={(event) => onChange({ ...preset, instruction: event.target.value })}
				rows={2}
				placeholder={t("settings.presetInstructionPlaceholder")}
				aria-label={t("settings.presetInstruction")}
				className={cn(TEXTAREA_FILL_CLASS, "w-full resize-y leading-relaxed")}
			/>
		</li>
	);
}

/**
 * 设置 → 扩展里的「优化提示词」页。宿主没有声明式的设置 schema，页面自己拼，
 * 但分组卡片、设置行、分段控件与模型选择器都用宿主的，看起来与内置设置页一致。改动自动保存。
 */
export function SettingsView(): JSX.Element {
	const { t } = useTranslation();
	const [settings, setSettings] = useState<OptimizerSettings | null>(null);
	const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
	const pending = useRef<OptimizerSettings | null>(null);

	useEffect(() => {
		let alive = true;
		void loadSettings().then((value) => {
			if (alive) setSettings(value);
		});
		return () => {
			alive = false;
		};
	}, []);

	// 离开页面时把还没写盘的改动写掉。
	useEffect(
		() => () => {
			if (timer.current) clearTimeout(timer.current);
			if (pending.current) void saveSettings(pending.current);
		},
		[],
	);

	const update = useCallback((patch: Partial<OptimizerSettings>) => {
		setSettings((previous) => {
			if (!previous) return previous;
			const next = { ...previous, ...patch };
			pending.current = next;
			if (timer.current) clearTimeout(timer.current);
			timer.current = setTimeout(() => {
				pending.current = null;
				void saveSettings(next);
			}, SAVE_DELAY_MS);
			return next;
		});
	}, []);

	if (!settings) {
		return <div className="px-6 py-4 text-[12px] text-muted-foreground">{t("settings.loading")}</div>;
	}

	const updatePreset = (id: string, next: OptimizePreset) =>
		update({ presets: settings.presets.map((preset) => (preset.id === id ? next : preset)) });

	return (
		// 宿主把插件页铺满且不替它滚动（外层 overflow-hidden、插件根是 display: contents），滚动容器得自己给。
		<div className="min-h-0 flex-1 overflow-y-auto">
			<div className="mx-auto flex w-full max-w-2xl flex-col gap-2 px-6 py-5">
				<div>
					<h1 className="text-[15px] font-semibold text-foreground">{t("settings.title")}</h1>
					<p className="mt-1 mb-4 text-[12px] leading-relaxed text-muted-foreground">{t("settings.tagline")}</p>
				</div>

				<SettingSection section={{ id: "prompt-optimizer-mode", title: t("settings.modeSection") }}>
					<SettingRow title={t("settings.mode")} description={t(`settings.modeHint.${settings.mode}`)}>
						<SegmentedControl<OptimizeMode>
							items={[
								{ key: "direct", label: t("settings.modeDirect") },
								{ key: "options", label: t("settings.modeOptions") },
							]}
							value={settings.mode}
							onChange={(mode) => update({ mode })}
							className="h-8"
						/>
					</SettingRow>
					{settings.mode === "direct" ? (
						<div className="px-4 py-3">
							<div className="text-[13px] font-medium text-foreground">{t("settings.guidance")}</div>
							<div className="mt-0.5 text-[12px] leading-relaxed text-muted-foreground">{t("settings.guidanceHint")}</div>
							<textarea
								value={settings.guidance}
								onChange={(event) => update({ guidance: event.target.value })}
								rows={4}
								placeholder={t("settings.guidancePlaceholder")}
								aria-label={t("settings.guidance")}
								className={cn(TEXTAREA_FILL_CLASS, "mt-2 w-full resize-y leading-relaxed")}
							/>
						</div>
					) : (
						<div className="px-4 py-3">
							<div className="text-[13px] font-medium text-foreground">{t("settings.presets")}</div>
							<div className="mt-0.5 text-[12px] leading-relaxed text-muted-foreground">{t("settings.presetsHint")}</div>
							<ul className="mt-3 flex flex-col gap-2">
								{settings.presets.map((preset) => (
									<PresetEditor
										key={preset.id}
										preset={preset}
										onChange={(next) => updatePreset(preset.id, next)}
										onRemove={() => update({ presets: settings.presets.filter((entry) => entry.id !== preset.id) })}
									/>
								))}
							</ul>
							<Button
								type="button"
								variant="outline"
								size="sm"
								className="mt-3"
								onClick={() =>
									update({ presets: [...settings.presets, { id: newPresetId(), name: "", instruction: "" }] })
								}
							>
								<span className="icon-[solar--add-circle-linear] size-4" />
								{t("settings.addPreset")}
							</Button>
						</div>
					)}
				</SettingSection>

				<SettingSection section={{ id: "prompt-optimizer-generation", title: t("settings.generationSection") }}>
					<SettingRow title={t("settings.model")} description={t("settings.modelHint")}>
						<ModelPicker
							value={settings.modelKey}
							onChange={(modelKey) => update({ modelKey })}
							emptyOption={{ label: t("settings.modelDefault") }}
							placeholder={t("settings.modelDefault")}
							ariaLabel={t("settings.model")}
							className="w-56"
						/>
					</SettingRow>
					<SettingRow title={t("settings.resultCount")} description={t("settings.resultCountHint")} border={false}>
						<Stepper
							value={settings.resultCount}
							onValueChange={(resultCount) => update({ resultCount })}
							min={RESULT_COUNT_MIN}
							max={RESULT_COUNT_MAX}
							size="sm"
							aria-label={t("settings.resultCount")}
						/>
					</SettingRow>
				</SettingSection>
			</div>
		</div>
	);
}
