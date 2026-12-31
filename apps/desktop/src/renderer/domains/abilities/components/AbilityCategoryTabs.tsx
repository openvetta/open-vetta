import type { MarketplaceCategory } from "@preload/api";
import { HeaderTabsView } from "@vetta-org/theme-ui/app-shell/HeaderTabsView";
import { useTranslation } from "react-i18next";
import { resolveCategoryLabel } from "../lib/ability-presentation";

/** 规范名不会是空串，拿来当「全部」的 key。 */
const ALL = "";

/** 顶栏左侧的分类标签；没有分类（如「个人」分区）时不显示。 */
export function AbilityCategoryTabs({
	categories,
	value,
	onChange,
}: {
	categories: MarketplaceCategory[];
	/** null 为全部。 */
	value: string | null;
	onChange: (category: string | null) => void;
}): JSX.Element | null {
	const { t, i18n } = useTranslation("abilities");
	if (categories.length === 0) return null;
	return (
		<HeaderTabsView
			label={t("category.label")}
			tabs={[
				{ key: ALL, label: t("category.all") },
				...categories.map(({ id, i18n: labels }) => ({
					key: id,
					label: resolveCategoryLabel(id, labels, i18n.language),
				})),
			]}
			active={value ?? ALL}
			onSelect={(key) => onChange(key === ALL ? null : key)}
		/>
	);
}
