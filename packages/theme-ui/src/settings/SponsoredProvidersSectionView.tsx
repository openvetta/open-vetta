import type { JSX, ReactNode } from "react";
import { Button } from "@vetta-org/ui";
import { SettingSection, type SettingSectionMeta, settingRowDividerClass } from "./SettingChrome";

const SECTION: SettingSectionMeta = { id: "models-sponsored-providers" };

/** 赞助介绍完整换行显示，配置里的换行保留。 */
export const SPONSOR_INTRO_CLASS = "leading-relaxed whitespace-pre-line break-words";

/** 「赞助供应商」：版式与预设服务商一致，行由调用方给出。 */
export function SponsoredProvidersSectionView({
	title,
	children,
}: {
	readonly title: string;
	readonly children: ReactNode;
}): JSX.Element {
	return (
		<div className="mt-6">
			<SettingSection section={SECTION} title={title}>
				{children}
			</SettingSection>
		</div>
	);
}

/** 只有介绍和链接的赞助行：对方还没有可直接启用的模型服务时用它。 */
export function SponsoredProviderLinkRowView({
	name,
	description,
	icon,
	linkLabel,
	onOpenLink,
}: {
	readonly name: string;
	readonly description: string;
	readonly icon: ReactNode;
	readonly linkLabel: string;
	readonly onOpenLink: () => void;
}): JSX.Element {
	return (
		<div className={`relative flex items-start gap-3 px-4 py-3 ${settingRowDividerClass}`}>
			{/* 占住可展开行的箭头位置，图标才能与它们对齐。 */}
			<span aria-hidden className="h-4 w-4 shrink-0" />
			{icon}
			<div className="min-w-0 flex-1">
				<div className="truncate text-[13px] font-medium text-foreground">{name}</div>
				<div className={`mt-0.5 text-[11px] text-muted-foreground ${SPONSOR_INTRO_CLASS}`}>{description}</div>
			</div>
			<ProviderLinkButton label={linkLabel} onClick={onOpenLink} />
		</div>
	);
}

/** 行右侧的快捷链接，在浏览器里打开服务商网站。 */
export function ProviderLinkButton({
	label,
	onClick,
}: {
	readonly label: string;
	readonly onClick: () => void;
}): JSX.Element {
	return (
		<Button
			variant="ghost"
			size="sm"
			onClick={onClick}
			className="h-7 gap-1 rounded-full px-2.5 text-[12px] text-muted-foreground hover:text-foreground"
		>
			{label}
			<span className="icon-[mdi--arrow-top-right] h-3.5 w-3.5" />
		</Button>
	);
}
