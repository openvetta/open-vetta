import type { JSX, ReactNode } from "react";
import { cn, Tooltip } from "@vetta-org/ui";

/** Minimal section meta used by settings chrome (desktop registry satisfies this). */
export interface SettingSectionMeta {
	readonly id: string;
	readonly title?: string;
	readonly titleKey?: string;
}

export function SettingRow({
	title,
	description,
	children,
	border = true,
}: {
	title: string;
	description?: string;
	children: ReactNode;
	border?: boolean;
}): JSX.Element {
	return (
		<div
			className={cn(
				"relative flex items-center justify-between gap-6 px-4 py-2.5",
				// 分隔线用伪元素而不是 border：两侧各让出 px-4，和卡片圆角、内容缩进对齐。
				border && "after:absolute after:inset-x-4 after:bottom-0 after:h-px after:bg-border",
			)}
		>
			<div className="flex min-w-0 flex-1 basis-0 items-center gap-1.5">
				<span className="truncate text-[13px] font-medium text-foreground" title={title}>
					{title}
				</span>
				{/* 说明不占行高：挂到标题右侧的 info 图标上，悬停才展开。 */}
				{description && (
					<Tooltip content={description}>
						<button
							type="button"
							aria-label={description}
							className="flex shrink-0 items-center justify-center rounded-full text-muted-foreground/60 outline-none transition-colors hover:text-foreground focus-visible:ring-1 focus-visible:ring-ring"
						>
							<span aria-hidden="true" className="icon-[solar--info-circle-bold] h-3.5 w-3.5" />
						</button>
					</Tooltip>
				)}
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
			{hasTitle &&
				(typeof renderedTitle === "string" ? (
					<h2
						id={section.id}
						className={cn(
							"px-4 text-[13px] font-medium text-foreground",
							description ? "mb-1" : "mb-3",
						)}
					>
						{renderedTitle}
					</h2>
				) : (
					<div
						id={section.id}
						className={cn(
							"px-4 text-[13px] font-medium text-foreground",
							description ? "mb-1" : "mb-3",
						)}
					>
						{renderedTitle}
					</div>
				))}
			{description && <p className="mb-3 px-4 text-[12px] text-muted-foreground">{description}</p>}
			<div
				id={hasTitle ? undefined : section.id}
				// 无边框卡片：靠 bg-card 与页面底拉开层次，深浅主题下都不贴一道描边。
				className="overflow-hidden rounded-xl bg-card"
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
