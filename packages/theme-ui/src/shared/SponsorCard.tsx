import type { JSX } from "react";
import { Button } from "@vetta-org/ui";
import { cn } from "@vetta-org/ui/utils";

export interface SponsorView {
	readonly name: string;
	readonly tagline: string;
	readonly description: string;
	/** 优惠信息，用主题色突出。 */
	readonly offer?: string;
	readonly logo: { readonly light: string; readonly dark: string };
	/** 「赞助」标识，任何样式都必须显示。 */
	readonly badge: string;
	readonly onOpen: () => void;
}

/** 横条：模型设置页与更新弹窗共用，整块可点。 */
export function SponsorBannerView({ sponsor }: { readonly sponsor: SponsorView }): JSX.Element {
	return (
		<button
			type="button"
			onClick={sponsor.onOpen}
			aria-label={`${sponsor.badge} · ${sponsor.name}`}
			className="flex w-full items-center gap-5 rounded-xl bg-muted/50 px-5 py-4 text-left outline-none transition-colors hover:bg-muted focus-visible:ring-1 focus-visible:ring-ring"
		>
			<SponsorLogo sponsor={sponsor} className="h-6 max-w-32" />
			<span className="min-w-0 flex-1">
				<span className="block text-[13px] font-medium text-foreground">{sponsor.tagline}</span>
				{sponsor.offer && <span className="mt-0.5 block text-[12px] text-primary">{sponsor.offer}</span>}
			</span>
			<SponsorBadge label={sponsor.badge} />
		</button>
	);
}

/** 角落卡片：新会话页的一次性介绍，可以关掉。定位由调用方决定。 */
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
			className="w-80 rounded-xl bg-popover p-5 text-popover-foreground shadow-lg"
		>
			<div className="flex items-center gap-3">
				<SponsorLogo sponsor={sponsor} className="h-6 max-w-40" />
				<SponsorBadge label={sponsor.badge} />
				<Button
					variant="ghost"
					size="icon-sm"
					onClick={onClose}
					aria-label={closeLabel}
					title={closeLabel}
					className="-mr-2 ml-auto text-muted-foreground hover:text-foreground"
				>
					<span className="icon-[mdi--close] h-4 w-4" />
				</Button>
			</div>
			<p className="mt-4 text-[14px] font-medium">{sponsor.tagline}</p>
			<p className="mt-1.5 text-[12px] leading-relaxed text-muted-foreground">{sponsor.description}</p>
			{sponsor.offer && <p className="mt-2 text-[12px] leading-relaxed text-primary">{sponsor.offer}</p>}
			<Button variant="primary" size="sm" onClick={sponsor.onOpen} className="mt-4 w-full">
				{actionLabel}
			</Button>
		</aside>
	);
}

function SponsorLogo({
	sponsor,
	className,
}: {
	readonly sponsor: SponsorView;
	readonly className: string;
}): JSX.Element {
	const shared = cn("w-auto shrink-0 object-contain object-left select-none", className);
	return (
		<>
			<img src={sponsor.logo.light} alt={sponsor.name} draggable={false} className={cn(shared, "dark:hidden")} />
			<img src={sponsor.logo.dark} alt={sponsor.name} draggable={false} className={cn(shared, "hidden dark:block")} />
		</>
	);
}

function SponsorBadge({ label }: { readonly label: string }): JSX.Element {
	return (
		<span className="shrink-0 rounded-full bg-accent/60 px-2 py-0.5 text-[11px] text-muted-foreground">{label}</span>
	);
}
