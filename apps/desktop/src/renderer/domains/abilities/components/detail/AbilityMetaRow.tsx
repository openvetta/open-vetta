import { settingRowDividerClass } from "@vetta-org/theme-ui/settings";
import { cn } from "@vetta-org/ui";
import type { JSX, ReactNode } from "react";

/** 元信息行：版式与设置分组的行一致，左标签、右值，末行自动收线。 */
export function AbilityMetaRow({ label, children }: { label: string; children: ReactNode }): JSX.Element {
	return (
		<div className={cn("relative flex items-start justify-between gap-6 px-4 py-2.5 text-[13px]", settingRowDividerClass)}>
			<dt className="max-w-[40%] shrink-0 break-words font-medium text-foreground">{label}</dt>
			<dd className="min-w-0 break-words text-right text-muted-foreground">{children}</dd>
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
			className="flex min-w-0 items-center justify-end gap-1 transition-colors hover:text-foreground"
		>
			<span className="truncate">{href.replace(/^https?:\/\//, "").replace(/\/$/, "")}</span>
			<span aria-hidden="true" className="icon-[solar--arrow-right-up-linear] h-3.5 w-3.5 shrink-0" />
		</a>
	);
}
