import { cn, PANEL_SHADOW_CLASS } from "@vetta-org/ui/utils";
import type { ReactNode } from "react";

/** 可选卡片外壳；每一屏也可以不用卡片，自己决定舞台左侧的外观。 */
export function LaunchTipCard({ children }: { readonly children: ReactNode }): JSX.Element {
	return (
		<div className={cn("rounded-2xl bg-card/90 p-5 backdrop-blur-sm", PANEL_SHADOW_CLASS)}>{children}</div>
	);
}

/** 启动提示每一屏的通用版式；具体内容仍由各屏组件自己决定。 */
export function LaunchTipSlideLayout({
	icon,
	eyebrow,
	title,
	description,
	children,
}: {
	readonly icon?: string;
	readonly eyebrow: string;
	readonly title: string;
	readonly description: string;
	readonly children?: ReactNode;
}): JSX.Element {
	return (
		<div className="flex flex-col">
			{icon ? (
				<div className="flex size-12 items-center justify-center rounded-2xl border border-border/50 bg-card/40">
					<span className={cn(icon, "h-6 w-6 text-primary")} aria-hidden />
				</div>
			) : null}
			<p className={cn("text-[11px] font-semibold tracking-[0.08em] text-primary uppercase", icon && "mt-4")}>
				{eyebrow}
			</p>
			<h3 className="mt-1.5 text-[19px] leading-snug font-semibold tracking-tight text-foreground">{title}</h3>
			<p className="mt-2 text-[13px] leading-relaxed text-muted-foreground">{description}</p>
			{children ? <div className="mt-5">{children}</div> : null}
		</div>
	);
}

export function LaunchTipPath({ segments }: { readonly segments: readonly string[] }): JSX.Element {
	return (
		<div className="mt-4 flex items-center gap-1.5 text-[12px] text-muted-foreground">
			<span aria-hidden className="icon-[solar--settings-linear] h-3.5 w-3.5" />
			{segments.map((segment, index) => (
				<span key={segment} className="flex items-center gap-1.5">
					{index > 0 ? (
						<span aria-hidden className="text-muted-foreground/50">
							-
						</span>
					) : null}
					{segment}
				</span>
			))}
		</div>
	);
}
