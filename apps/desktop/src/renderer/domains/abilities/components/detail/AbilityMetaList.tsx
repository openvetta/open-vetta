import type { AbilityMetaEntry, AbilityMetaKey } from "@shared/lib/api";
import { cn } from "@vetta-org/ui";
import { useTranslation } from "react-i18next";
import type { AbilitiesModel, AbilityItem } from "../../types";
import { AbilityMetaLink, AbilityMetaRow } from "./AbilityMetaRow";
import { DETAIL_FILL, DETAIL_LABEL } from "./ability-detail-surface";
import { AbilitySourceMetaRow, AbilitySourceRelations } from "./AbilitySourceMeta";

/** 预置键 → i18n label key。未知键当作自定义条目处理（服务端已白名单校验，这里只是渲染兜底）。 */
const META_LABEL_KEYS = {
	homepage: "meta.homepage",
	repository: "meta.repository",
	docs: "meta.docs",
	license: "meta.license",
} as const satisfies Record<AbilityMetaKey, string>;

/**
 * 详情页元信息表：官网 / 仓库 / 文档 / 开源协议 + 运营自定义条目。
 * 顺序即 raw.detail.meta 的数组顺序（运营在 admin 里排定）。
 */
export function AbilityMetaList({
	meta,
	item,
	model,
}: {
	meta: AbilityMetaEntry[] | undefined;
	item: AbilityItem;
	model: AbilitiesModel;
}): JSX.Element {
	const { t } = useTranslation("abilities");
	const entries = (meta ?? []).filter((entry) => entry.value.trim().length > 0);

	return (
		<section>
			<div className={cn("mb-3", DETAIL_LABEL)}>{t("meta.title")}</div>
			<dl className={cn("overflow-hidden", DETAIL_FILL)}>
				{entries.map((entry, index) => (
					<AbilityMetaRow
						key={`${entry.key ?? entry.label ?? ""}-${index}`}
						label={entry.key && entry.key in META_LABEL_KEYS ? t(META_LABEL_KEYS[entry.key]) : (entry.label ?? "")}
					>
						<MetaValue value={entry.value} />
					</AbilityMetaRow>
				))}
				<AbilitySourceMetaRow item={item} />
			</dl>
			<AbilitySourceRelations item={item} model={model} />
		</section>
	);
}

/** http(s) 开头渲染为可点击链接，其余按纯文本。 */
function MetaValue({ value }: { value: string }): JSX.Element {
	const trimmed = value.trim();
	if (!trimmed.startsWith("http://") && !trimmed.startsWith("https://")) {
		return <span>{trimmed}</span>;
	}
	return <AbilityMetaLink href={trimmed} />;
}
