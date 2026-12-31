import { useNavigate } from "@tanstack/react-router";
import { cn } from "@vetta-org/ui";
import { useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { pickBannerItems } from "../lib/banner-picks";
import type { AbilityBannerIcon } from "../types";
import { AbilityIcon } from "./AbilityIcon";

const LEAD_CLASS = "text-[22px] font-medium leading-[1.5] tracking-tight text-foreground";

/**
 * 能力市场顶部的推荐位：左边用大字说明这个能力做什么，右边一列名称当目录，点哪个看哪个。
 * 直接排在页面上，不要卡片、色块和装饰，也不自动轮播。
 * 能力图标多为 128px 位图，只按小尺寸用，放大会糊。
 */
export function AbilitiesBanner({ icons }: { icons: AbilityBannerIcon[] }): JSX.Element {
	const { t } = useTranslation("abilities");
	const navigate = useNavigate();
	// 每次进入页面换一批；页面停留期间目录刷新不会让推荐项换位。
	const [seed] = useState(() => Math.random().toString(36));
	const items = useMemo(() => pickBannerItems(icons, seed), [icons, seed]);
	const [selectedId, setSelectedId] = useState<string | null>(null);
	const active = items.find((item) => item.id === selectedId) ?? items[0];

	return (
		<div
			data-tour="capabilities-banner"
			className="hidden h-[160px] gap-16 min-[900px]:flex"
		>
			{active ? (
				<>
					<div
						key={active.id}
						className="flex min-w-0 flex-1 flex-col items-start gap-5 animate-in fade-in duration-200 motion-reduce:animate-none"
					>
						<p className={cn("line-clamp-3 text-pretty", LEAD_CLASS)}>{active.description || active.title}</p>
						<button
							type="button"
							onClick={() => void navigate({ to: "/abilities", search: { detail: active.id } })}
							className="group flex items-center gap-1 rounded-sm text-[13px] font-medium text-foreground outline-none focus-visible:ring-1 focus-visible:ring-ring"
						>
							{t("banner.details")}
							<span
								aria-hidden
								className="icon-[solar--arrow-right-linear] h-3.5 w-3.5 transition-transform group-hover:translate-x-0.5 motion-reduce:transition-none"
							/>
						</button>
					</div>
					<ul className="flex w-52 shrink-0 flex-col justify-between">
						{items.map((item) => {
							const selected = item.id === active.id;
							return (
								<li key={item.id}>
									<button
										type="button"
										aria-current={selected}
										onClick={() => setSelectedId(item.id)}
										className={cn(
											"flex h-8 w-full items-center gap-2.5 rounded-sm text-left text-[13px] outline-none transition-colors focus-visible:ring-1 focus-visible:ring-ring",
											selected ? "font-medium text-foreground" : "text-muted-foreground/70 hover:text-foreground",
										)}
									>
										<AbilityIcon
											icon={item.icon}
											type={item.type}
											className="h-5 w-5 rounded-md border-0 bg-transparent"
											iconClassName="h-4 w-4"
										/>
										<span className="truncate">{item.title}</span>
									</button>
								</li>
							);
						})}
					</ul>
				</>
			) : (
				<div className="flex flex-col justify-center">
					<p className={LEAD_CLASS}>{t("banner.title")}</p>
					<p className="mt-1.5 text-[13px] text-muted-foreground">{t("banner.description")}</p>
				</div>
			)}
		</div>
	);
}
