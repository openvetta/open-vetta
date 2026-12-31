import { settingRowDividerClass } from "@vetta-org/theme-ui/settings";
import { cn } from "@vetta-org/ui";
import type { JSX, ReactNode } from "react";

/** 元信息行：沿用设置分组的卡片行，标签在上、值在下，统一左对齐；末行自动收线。 */
export function AbilityMetaRow({ label, children }: { label: string; children: ReactNode }): JSX.Element {
	return (
		<div className={cn("relative flex flex-col gap-1 px-4 py-3", settingRowDividerClass)}>
			<dt className="break-words text-[13px] font-medium text-foreground">{label}</dt>
			<dd className="min-w-0 break-words text-[12px] leading-relaxed text-muted-foreground">{children}</dd>
		</div>
	);
}

/** 链接值：省去协议头，过长时单行截断，完整地址放在 title。 */
export function AbilityMetaLink({ href }: { href: string }): JSX.Element {
	return (
		<a
			href={href}
			title={href}
			target="_blank"
			rel="noreferrer"
			className="flex w-fit max-w-full items-center gap-1 transition-colors hover:text-foreground"
		>
			<span className="truncate">{href.replace(/^https?:\/\//, "").replace(/\/$/, "")}</span>
			<span aria-hidden="true" className="icon-[solar--arrow-right-up-linear] h-3 w-3 shrink-0" />
		</a>
	);
}
