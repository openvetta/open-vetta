import { formatShortcut } from "@shared/lib/platform";
import { type SidebarSessionGrouping, type SidebarSessionSort, sidebarSessionViewAtom } from "@shared/store/atoms";
import {
	moveSection,
	type SidebarSectionId,
	setSectionVisible,
	sidebarSectionLayoutAtom,
	sidebarStatusSectionLayoutAtom,
} from "@shared/store/sidebar-sections";
import type { ContextMenuNode } from "@vetta-org/theme-ui/shared";
import { useAtom } from "jotai";
import { useTranslation } from "react-i18next";
import { useConversationTagFilterModel } from "./useConversationTagFilterModel";
import { useSidebarProjectFilterModel } from "./useSidebarProjectFilterModel";

const GROUPINGS = [
	{ value: "project", labelKey: "sidebar.view.groupByProject" },
	{ value: "status", labelKey: "sidebar.view.groupByStatus" },
] as const satisfies readonly { value: SidebarSessionGrouping; labelKey: string }[];

const SORTS = [
	{ value: "updated", labelKey: "sidebar.view.sortUpdated" },
	{ value: "created", labelKey: "sidebar.view.sortCreated" },
] as const satisfies readonly { value: SidebarSessionSort; labelKey: string }[];

const SECTION_LABEL_KEYS = {
	projects: "sidebar.view.sectionProjects",
	conversations: "sidebar.view.sectionConversations",
	claw: "sidebar.view.sectionClaw",
	archived: "sidebar.view.sectionArchived",
} as const satisfies Record<SidebarSectionId, string>;

/** 侧栏会话的「过滤 / 标签 / 分组方式 / 排序方式 / 展示」菜单，由侧边栏底部的筛选按钮打开。 */
export function useSidebarSessionViewMenu(): ContextMenuNode[] {
	const { t } = useTranslation("project");
	const [view, setView] = useAtom(sidebarSessionViewAtom);
	const [layout, setLayout] = useAtom(
		view.grouping === "status" ? sidebarStatusSectionLayoutAtom : sidebarSectionLayoutAtom,
	);
	const projectFilter = useSidebarProjectFilterModel();
	const tagFilter = useConversationTagFilterModel();
	return [
		{
			kind: "submenu",
			id: "session-filter",
			label: t("sidebar.view.filter"),
			iconClassName: "icon-[solar--filter-linear]",
			items: projectFilter.menuItems,
		},
		{
			kind: "submenu",
			id: "session-tags",
			label: t("sidebar.view.tags"),
			iconClassName: "icon-[solar--tag-linear]",
			items: tagFilter.menuItems,
		},
		{
			kind: "submenu",
			id: "session-grouping",
			label: t("sidebar.view.grouping"),
			iconClassName: "icon-[solar--layers-minimalistic-linear]",
			items: GROUPINGS.map(
				({ value, labelKey }): ContextMenuNode => ({
					kind: "item",
					id: `grouping-${value}`,
					label: t(labelKey),
					checked: view.grouping === value,
					onSelect: () => setView({ grouping: value }),
				}),
			),
		},
		{
			kind: "submenu",
			id: "session-sort",
			label: t("sidebar.view.sort"),
			iconClassName: "icon-[solar--sort-vertical-linear]",
			items: SORTS.map(
				({ value, labelKey }): ContextMenuNode => ({
					kind: "item",
					id: `sort-${value}`,
					label: t(labelKey),
					checked: view.sort === value,
					onSelect: () => setView({ sort: value }),
				}),
			),
		},
		{
			kind: "submenu",
			id: "session-sections",
			label: t("sidebar.view.sections"),
			iconClassName: "icon-[solar--eye-linear]",
			items: [
				{
					kind: "sortable",
					id: "section-layout",
					items: layout.order.map((id) => ({
						id,
						label: t(SECTION_LABEL_KEYS[id]),
						checked: !layout.hidden.includes(id),
					})),
					reorderHint: t("sidebar.view.sectionReorderHint", {
						keys: `${formatShortcut("alt")} ↑/↓`,
					}),
					onCheckedChange: (id, checked) => setLayout(setSectionVisible(layout, id as SidebarSectionId, checked)),
					onMove: (id, beforeId) =>
						setLayout(moveSection(layout, id as SidebarSectionId, beforeId as SidebarSectionId | null)),
				},
			],
		},
	];
}
