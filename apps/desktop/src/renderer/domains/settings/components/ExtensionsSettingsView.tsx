import { SettingDescriptionHint, settingRowDividerClass, settingsChildIconBackground } from "@vetta-org/theme-ui/settings";
import { cn } from "@vetta-org/ui";
import { useSettingsPageHeader } from "./useSettingsPageHeader";
import type { ExtensionEntryModel, ExtensionsSettingsModel } from "./useExtensionsSettingsModel";

/** 图标底色与设置侧栏展开的同一入口一致（同一个 key 取色），白前景压在上面。 */
function ExtensionIcon({ entry }: { entry: ExtensionEntryModel }): JSX.Element {
	return (
		<span
			className={cn(
				"flex size-7 shrink-0 items-center justify-center rounded-lg text-white",
				settingsChildIconBackground(entry.key),
			)}
		>
			{entry.iconUrl ? (
				// 插件图片自带颜色，压成白色剪影才和其他白前景图标一致。
				<img src={entry.iconUrl} alt="" className="size-4 object-contain brightness-0 invert" />
			) : (
				<span className={`${entry.icon} size-4`} aria-hidden="true" />
			)}
		</span>
	);
}

/**
 * 入口行，外观对齐设置行：13px 标题，说明收进标题右侧的 info 图标，悬停才展开。
 *
 * 整行可点靠按钮的 `after:inset-0` 铺满行；info 图标是独立按钮，不能嵌进入口按钮里，
 * 所以放在它旁边并抬到 `z-10`，压在铺满的点击层之上。
 */
function ExtensionRow({ entry }: { entry: ExtensionEntryModel }): JSX.Element {
	return (
		<div
			className={cn(
				"group relative flex min-w-0 items-center gap-1.5 px-4 py-2.5 transition-colors duration-200 hover:bg-accent/40 has-[>button:focus-visible]:bg-accent/40",
				settingRowDividerClass,
			)}
		>
			<button
				type="button"
				onClick={entry.open}
				className="flex min-w-0 items-center gap-3 text-left outline-none after:absolute after:inset-0"
			>
				<ExtensionIcon entry={entry} />
				<span className="truncate text-[13px] font-medium text-foreground">{entry.label}</span>
			</button>
			{entry.description ? (
				<span className="relative z-10 flex">
					<SettingDescriptionHint description={entry.description} />
				</span>
			) : null}
			<span
				className="icon-[solar--alt-arrow-right-linear] ms-auto size-4 shrink-0 text-muted-foreground/60 transition-colors duration-200 group-hover:text-foreground"
				aria-hidden="true"
			/>
		</div>
	);
}

/** 扩展增强：把插件自己的工作区页面列成入口，点击直达；这里不承载任何插件配置。 */
export function ExtensionsSettingsView({ model }: { model: ExtensionsSettingsModel }): JSX.Element {
	useSettingsPageHeader({ title: model.labels.title, description: model.labels.description });

	return (
		<div className="mx-auto w-full max-w-[680px] px-8 pt-2 pb-4">
			{model.entries.length === 0 ? (
				<div className="rounded-xl border border-dashed border-border bg-card/20 px-5 py-8 text-center">
					<span
						className="icon-[solar--widget-2-linear] mx-auto mb-3 block size-6 text-muted-foreground/60"
						aria-hidden="true"
					/>
					<p className="text-[13px] text-foreground">{model.labels.empty}</p>
					<p className="mt-1 text-[12px] text-muted-foreground">{model.labels.emptyHint}</p>
				</div>
			) : (
				<>
					<div className="mb-3 flex items-baseline gap-2 px-4">
						<h2 className="text-[13px] font-medium text-foreground">{model.labels.sectionTitle}</h2>
						<span className="text-[12px] text-muted-foreground">{model.labels.count}</span>
					</div>
					{/* 与设置分组同一张无边框卡：行之间只用两端留空的发丝线分隔。 */}
					<div className="overflow-hidden rounded-xl bg-card">
						{model.entries.map((entry) => (
							<ExtensionRow key={entry.key} entry={entry} />
						))}
					</div>
				</>
			)}
		</div>
	);
}
