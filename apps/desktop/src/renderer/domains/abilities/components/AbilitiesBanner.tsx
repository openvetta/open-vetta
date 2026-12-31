import { useNavigate } from "@tanstack/react-router";
import { cn } from "@vetta-org/ui";
import { useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { bannerRows } from "../lib/banner-picks";
import type { AbilityBannerIcon } from "../types";
import { AbilityIcon } from "./AbilityIcon";

/** 靠近横幅边缘的图标渐隐，避免被硬切一刀。 */
const WALL_FADE =
	"linear-gradient(to bottom, transparent, #000 36px, #000 calc(100% - 36px), transparent), linear-gradient(to left, transparent, #000 56px)";

/**
 * 能力市场顶部横幅：一块平底，左边一句说明，右边是市场里真实能力的图标墙，点图标进详情。
 * 图标墙铺到横幅边缘并在上、下、右三边渐隐，中间一行错开半格。底色不加渐变、描边、投影，也不轮播。
 * 能力图标多为 128px 位图，只按小尺寸用，放大会糊。
 */
export function AbilitiesBanner({ icons }: { icons: AbilityBannerIcon[] }): JSX.Element {
	const { t } = useTranslation("abilities");
	const navigate = useNavigate();
	// 每次进入页面换一批；页面停留期间目录刷新不会让图标换位。
	const [seed] = useState(() => Math.random().toString(36));
	const rows = useMemo(() => bannerRows(icons, seed), [icons, seed]);

	return (
		<div
			data-tour="capabilities-banner"
			className="hidden h-[132px] items-center justify-between gap-10 overflow-hidden rounded-xl bg-foreground/[0.05] pl-7 min-[900px]:flex"
		>
			<div className="min-w-0">
				<p className="text-[20px] font-semibold tracking-tight text-foreground">{t("banner.title")}</p>
				<p className="mt-1.5 text-[13px] leading-relaxed text-muted-foreground">{t("banner.description")}</p>
			</div>
			<div
				style={{ maskImage: WALL_FADE, maskComposite: "intersect" }}
				className="flex h-full shrink-0 flex-col items-end justify-center gap-2.5 overflow-hidden pr-2.5"
			>
				{rows.map((row, index) => (
					<div key={index} className={cn("flex gap-2.5", index === 1 && "translate-x-[29px]")}>
						{row.map((item) => (
							<button
								key={item.id}
								type="button"
								aria-label={item.title}
								title={item.title}
								onClick={() => void navigate({ to: "/abilities", search: { detail: item.id } })}
								className="rounded-xl outline-none transition-opacity hover:opacity-75 focus-visible:ring-2 focus-visible:ring-ring"
							>
								<AbilityIcon
									icon={item.icon}
									type={item.type}
									className="h-12 w-12 border-0 bg-foreground/[0.06]"
									iconClassName="h-6 w-6"
								/>
							</button>
						))}
					</div>
				))}
			</div>
		</div>
	);
}
