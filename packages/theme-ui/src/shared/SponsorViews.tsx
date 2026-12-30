import type { JSX } from "react";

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
