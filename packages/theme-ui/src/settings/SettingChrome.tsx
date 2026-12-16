import type { JSX, ReactNode } from "react";
import { cn, Tooltip } from "@vetta-org/ui";

/** Minimal section meta used by settings chrome (desktop registry satisfies this). */
export interface SettingSectionMeta {
	readonly id: string;
	readonly title?: string;
	readonly titleKey?: string;
}

/**
 * 卡片行分隔线：两端各让出 px-4（与内容缩进对齐）。浅色下 border 色偏重，降到 60%
 * 才不抢内容；深色维持原色。由 `SettingRow` 的 `border` 显式控制，不靠 `last:` 收线：
 * 调用方常在外面包一层搜索锚点 div，那样末行就不是最后一个子节点了。
 */
const SETTING_ROW_LINE_CLASS =
	"after:absolute after:inset-x-4 after:bottom-0 after:h-px after:bg-border/60 dark:after:bg-border";

/** 自有列表的行分隔线：行是直接兄弟节点时，末行自动收线。 */
export const settingRowDividerClass = cn(SETTING_ROW_LINE_CLASS, "last:after:hidden");


/** 设置项/分组标题右侧的说明入口：不占行高，悬停出一枚气泡。 */
export function SettingDescriptionHint({ description }: { description: string }): JSX.Element {
	return (
		<Tooltip content={description}>
			<button
				type="button"
				aria-label={description}
				className="group relative flex h-3.5 w-3.5 shrink-0 items-center justify-center rounded-full text-muted-foreground/40 outline-none transition-colors hover:text-foreground focus-visible:ring-1 focus-visible:ring-ring"
			>
				<span
					aria-hidden="true"
					className="icon-[solar--info-circle-linear] h-3.5 w-3.5 opacity-100 transition-opacity group-hover:opacity-0"
				/>
				<span
					aria-hidden="true"
					className="icon-[solar--info-circle-bold] absolute inset-0 h-3.5 w-3.5 opacity-0 transition-opacity group-hover:opacity-100"
				/>
			</button>
		</Tooltip>
	);
}

export function SettingRow({
	title,
	description,
	children,
	border = true,
	icon,
}: {
	title: string;
	description?: string;
	children: ReactNode;
	border?: boolean;
	/** 标题前的图标，如品牌标识。 */
	icon?: ReactNode;
}): JSX.Element {
	return (
		<div
			className={cn("relative flex items-center justify-between gap-6 px-4 py-2.5", border && SETTING_ROW_LINE_CLASS)}
		>
			<div className="flex min-w-0 flex-1 basis-0 items-center gap-1.5">
				{icon ? <span className="mr-1 flex shrink-0 items-center text-foreground">{icon}</span> : null}
				<span className="truncate text-[13px] font-medium text-foreground" title={title}>
					{title}
				</span>
				{/* 说明不占行高：挂到标题右侧的 info 图标上，悬停才展开。 */}
				{description && <SettingDescriptionHint description={description} />}
			</div>
			<div className="max-w-[min(100%,24rem)] shrink-0">{children}</div>
		</div>
	);
}

export function SettingSection({
	section,
	title,
	description,
	children,
	t,
}: {
	section: SettingSectionMeta;
	title?: ReactNode;
	description?: string;
	children: ReactNode;
	t?: (key: string) => string;
}): JSX.Element {
	const renderedTitle = title !== undefined ? title : t && section.titleKey ? t(section.titleKey) : section.title;
	const hasTitle =
		renderedTitle != null &&
		renderedTitle !== false &&
		!(typeof renderedTitle === "string" && renderedTitle.trim() === "");
	return (
		<div className="mb-6 py-1.5" data-setting-section-highlight-target={section.id}>
			{hasTitle && (
				<div className="mb-3 flex items-center gap-1.5 px-4">
					{typeof renderedTitle === "string" ? (
						<h2 id={section.id} className="min-w-0 text-[13px] font-medium text-foreground">
							{renderedTitle}
						</h2>
					) : (
						<div id={section.id} className="min-w-0 flex-1 text-[13px] font-medium text-foreground">
							{renderedTitle}
						</div>
					)}
					{/* 分组说明同样收进图标，标题行不额外占一行。 */}
					{description && <SettingDescriptionHint description={description} />}
				</div>
			)}
			{!hasTitle && description && (
				<p className="mb-3 px-4 text-[12px] text-muted-foreground">{description}</p>
			)}
			<div
				id={hasTitle ? undefined : section.id}
				// 无边框卡片：靠 bg-card 与页面底拉开层次，深浅主题下都不贴一道描边。
				className="overflow-hidden rounded-xl bg-card [contain:layout_style_paint]"
				data-setting-section-id={section.id}
			>
				{children}
			</div>
		</div>
	);
}

export function SettingHeading({
	section,
	title,
	className,
	t,
}: {
	section: SettingSectionMeta;
	title?: ReactNode;
	className?: string;
	t?: (key: string) => string;
}): JSX.Element {
	const renderedTitle = title ?? (t && section.titleKey ? t(section.titleKey) : section.title);
	return (
		<h2 id={section.id} className={cn("px-4 text-[13px] font-medium text-foreground", className)}>
			{renderedTitle}
		</h2>
	);
}
