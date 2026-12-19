import type { ReactNode } from "react";

/**
 * 画廊首页的分区标题（「我的设计」「从一套风格开始」）。
 *
 * 首页只有一套分区语言：标题 + 可选的右侧动作，数量以纯文字放在同行最右侧。
 */
export interface SectionHeaderProps {
	title: string;
	/** 同行最右侧的纯文字数量，例如「4 个项目」。 */
	count?: string;
	/** 右端动作区，例如「查看全部」。 */
	action?: ReactNode;
}

export function SectionHeader({ title, count, action }: SectionHeaderProps) {
	return (
		<header className="mb-4 flex min-w-0 items-center gap-2">
			<h2 className="shrink-0 text-[15px] font-semibold tracking-tight text-foreground">{title}</h2>
			<div className="flex-1" />
			{action}
			{count ? <span className="shrink-0 text-[11px] tabular-nums text-muted-foreground">{count}</span> : null}
		</header>
	);
}
