import {
	conversationFilterTagId,
	conversationTagEditorAtom,
	conversationTagsAtom,
	defaultConversationFilterAtom,
	tagConversationFilter,
} from "@shared/store/atoms";
import type { ActiveTagChipProps } from "@vetta-org/theme-ui/project/ActiveTagChip";
import type { ContextMenuNode } from "@vetta-org/theme-ui/shared/ContextMenuView";
import { useAtom, useAtomValue, useSetAtom } from "jotai";
import { useTranslation } from "react-i18next";

export interface ConversationTagFilterModel {
	/** 生效中的标签；没有筛选时为空。 */
	activeTag: ActiveTagChipProps | undefined;
	menuItems: readonly ContextMenuNode[];
}

/** 侧栏的标签筛选：漏斗菜单里选，列表顶部的标签显示并清除；两种分组方式共用。 */
export function useConversationTagFilterModel(): ConversationTagFilterModel {
	const { t } = useTranslation("project");
	const [filter, setFilter] = useAtom(defaultConversationFilterAtom);
	const { tags } = useAtomValue(conversationTagsAtom);
	const activeId = conversationFilterTagId(filter);
	const active = tags.find((tag) => tag.id === activeId);
	const openEditor = useSetAtom(conversationTagEditorAtom);
	const clear = (): void => setFilter("conversation");
	const tagItems: ContextMenuNode[] = [
		{ kind: "item", id: "all", label: t("sidebar.view.tagAll"), checked: activeId === null, onSelect: clear },
		// 顺序与会话右键菜单一致（按创建时间）。
		...tags.map(
			(tag): ContextMenuNode => ({
				kind: "item",
				id: tag.id,
				label: tag.name,
				dotColor: tag.color,
				checked: tag.id === activeId,
				onSelect: () => setFilter(tagConversationFilter(tag.id)),
			}),
		),
		{ kind: "separator", id: "manage-separator" },
	];

	return {
		activeTag: active && {
			label: active.name,
			color: active.color,
			clearLabel: t("sidebar.view.clearTag", { name: active.name }),
			onClear: clear,
		},
		menuItems: [
			...(tags.length > 0 ? tagItems : []),
			{
				kind: "item",
				id: "manage",
				label: t("contextMenu.tags.manage"),
				iconClassName: "icon-[solar--settings-linear]",
				onSelect: () => openEditor({ mode: "manage" }),
			},
		],
	};
}
