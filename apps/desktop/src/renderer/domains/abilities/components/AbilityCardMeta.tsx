import { useTranslation } from "react-i18next";
import { isAbilityListedInDiscover } from "../lib/ability-catalog-query";
import type { AbilityItem } from "../types";
import { AbilityDownloadCount } from "./AbilityDownloadCount";

/**
 * 「公开」条目的第三行：作者、下载次数、已安装。目录没提供的项直接省略，全都没有就不占行高。
 * 内置能力天然已安装且标题旁已有「内建」，不再重复标一次。
 */
export function AbilityCardMeta({ item }: { item: AbilityItem }): JSX.Element | null {
	const { t } = useTranslation("abilities");
	const showInstalled = item.installed && !item.isBuiltin;
	if (!isAbilityListedInDiscover(item) || (!item.author && item.downloadCount <= 0 && !showInstalled)) return null;
	return (
		<div className="mt-1 flex min-w-0 items-center gap-2 text-[11px] text-muted-foreground/70">
			{item.author && (
				<span className="truncate" title={item.author}>
					<span className="sr-only">{t("detail.meta.author")} </span>
					<span>{item.author}</span>
				</span>
			)}
			<AbilityDownloadCount count={item.downloadCount} />
			{showInstalled && (
				<span className="inline-flex shrink-0 items-center rounded-full bg-emerald-500/15 px-1.5 py-0.5 text-[10px] font-medium text-emerald-400">
					{t("status.installed")}
				</span>
			)}
		</div>
	);
}
