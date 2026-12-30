import type { JSX } from "react";
import { Button } from "@vetta-org/ui";
import { cn, FLOATING_SURFACE_CLASS } from "@vetta-org/ui/utils";

export interface SponsorView {
	readonly name: string;
	readonly tagline: string;
	/** 优惠信息。 */
	readonly offer?: string;
	/** data URL。 */
	readonly icon: string;
	/** 「赞助」标识，任何样式都必须显示。 */
	readonly badge: string;
	readonly onOpen: () => void;
}

/** 单行文字链接，接在更新弹窗的标题区下面，不占版面。 */
export function SponsorLineView({ sponsor }: { readonly sponsor: SponsorView }): JSX.Element {
	return (
		<button
			type="button"
			onClick={sponsor.onOpen}
			className="group flex max-w-full items-center gap-1.5 rounded-sm text-[12px] text-muted-foreground outline-none transition-colors hover:text-foreground focus-visible:ring-1 focus-visible:ring-ring"
		>
			<span className="shrink-0 text-muted-foreground/60">{sponsor.badge}</span>
			<img src={sponsor.icon} alt="" className="ml-0.5 h-3 w-auto shrink-0" />
			<span className="shrink-0 font-medium text-foreground">{sponsor.name}</span>
			<span className="truncate">{sponsor.tagline}</span>
			<span
				aria-hidden
				className="icon-[mdi--arrow-top-right] h-3 w-3 shrink-0 opacity-50 transition-opacity group-hover:opacity-100"
			/>
		</button>
	);
}

/** 角落小卡片：新会话页的一次性介绍，可以关掉。定位由调用方决定。 */
export function SponsorCornerCardView({
	sponsor,
	actionLabel,
	closeLabel,
	onClose,
}: {
	readonly sponsor: SponsorView;
	readonly actionLabel: string;
	readonly closeLabel: string;
	readonly onClose: () => void;
}): JSX.Element {
	return (
		<aside
			aria-label={`${sponsor.badge} · ${sponsor.name}`}
			className={cn(FLOATING_SURFACE_CLASS, "relative flex w-[300px] gap-3 p-4")}
		>
			<img src={sponsor.icon} alt="" draggable={false} className="mt-0.5 h-auto w-7 shrink-0 self-start select-none" />
			<div className="min-w-0 flex-1">
				<div className="flex items-baseline gap-1.5 pr-6">
					<span className="truncate text-[13px] font-medium">{sponsor.name}</span>
					<span className="shrink-0 text-[11px] text-muted-foreground/60">{sponsor.badge}</span>
				</div>
				<p className="mt-0.5 text-[12px] leading-relaxed text-muted-foreground">{sponsor.tagline}</p>
				{sponsor.offer && (
					<p className="mt-2 text-[12px] leading-relaxed text-pretty text-muted-foreground">{sponsor.offer}</p>
				)}
				<button
					type="button"
					onClick={sponsor.onOpen}
					className="mt-2.5 inline-flex items-center gap-0.5 rounded-sm text-[12px] font-medium text-primary outline-none transition-colors hover:text-primary/80 focus-visible:ring-1 focus-visible:ring-ring"
				>
					{actionLabel}
					<span aria-hidden className="icon-[mdi--arrow-top-right] h-3 w-3" />
				</button>
			</div>
			<Button
				variant="ghost"
				size="icon-xs"
				onClick={onClose}
				aria-label={closeLabel}
				title={closeLabel}
				className="absolute top-2.5 right-2.5"
			>
				<span className="icon-[mdi--close] h-3.5 w-3.5" />
			</Button>
		</aside>
	);
}
