import type { JSX } from "react";
import { cn } from "@vetta-org/ui/utils";

export interface GithubStarLinkProps {
	readonly label: string;
	readonly onClick: () => void;
	/** 悬停提示与无障碍名称；省略时用 label。页头挤时只剩图标，靠它说明用途。 */
	readonly title?: string;
	/** 只显示图标（如页头空间不够时）。 */
	readonly iconOnly?: boolean;
	readonly className?: string;
}

/**
 * 「去 GitHub 给 Vetta 点 Star」的文字链接：GitHub 图标 + 虚线下划线文字，无背景。
 * 新会话页页头、更新弹窗与版本介绍弹窗共用这一份，样式保持一致。
 */
export function GithubStarLink({ label, onClick, title, iconOnly = false, className }: GithubStarLinkProps): JSX.Element {
	const name = title ?? label;
	return (
		<button
			type="button"
			onClick={onClick}
			title={name}
			aria-label={name}
			className={cn(
				"no-drag inline-flex h-7 shrink-0 items-center gap-1.5 rounded-sm bg-transparent text-[12px] whitespace-nowrap",
				"text-muted-foreground outline-none select-none transition-colors hover:text-foreground",
				"focus-visible:ring-2 focus-visible:ring-ring/50",
				className,
			)}
		>
			<span aria-hidden className="icon-[mdi--github] size-3.5 shrink-0" />
			{!iconOnly && (
				<span className="underline decoration-current/50 decoration-dashed decoration-1 underline-offset-[3px]">
					{label}
				</span>
			)}
		</button>
	);
}
