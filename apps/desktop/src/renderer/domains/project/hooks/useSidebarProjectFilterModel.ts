import { pathBasename } from "@shared/lib/utils";
import { batchProjectsAtom, projectsAtom, sidebarSessionViewAtom } from "@shared/store/atoms";
import { setSectionVisible, sidebarHiddenProjectsAtom, sidebarSectionLayoutAtom } from "@shared/store/sidebar-sections";
import { MAIN_SPACE, spaceOf, spacesAtom } from "@shared/store/spaces";
import { isSshProjectUri } from "@vetta/ssh-transport/project-uri";
import { NO_PROJECT_ICON, PROJECT_TYPE_ICONS, REMOTE_PROJECT_ICON } from "@vetta-org/theme-ui/project";
import type { ContextMenuNode } from "@vetta-org/theme-ui/shared/ContextMenuView";
import { useAtom, useAtomValue } from "jotai";
import { useTranslation } from "react-i18next";

export interface SidebarProjectFilterModel {
	/** 当前工作空间里有内容被过滤掉。 */
	filtering: boolean;
	menuItems: readonly ContextMenuNode[];
}

/** 侧栏的「过滤」：勾选当前工作空间里要显示的项目，以及要不要显示不属于项目的对话。 */
export function useSidebarProjectFilterModel(): SidebarProjectFilterModel {
	const { t } = useTranslation("project");
	const spaces = useAtomValue(spacesAtom);
	const projects = useAtomValue(projectsAtom);
	const batchProjects = useAtomValue(batchProjectsAtom);
	const { grouping } = useAtomValue(sidebarSessionViewAtom);
	const [hiddenProjects, setHiddenProjects] = useAtom(sidebarHiddenProjectsAtom);
	// 「对话」与按项目分组时「展示」里的「对话列表」是同一个开关，两处不会各说各话。
	const [layout, setLayout] = useAtom(sidebarSectionLayoutAtom);
	const conversationsShown = !layout.hidden.includes("conversations");

	const entries = projects
		.filter(
			({ cwd, type, isDefault }) =>
				type !== "batch" && !isDefault && spaceOf(spaces, { kind: "project", key: cwd }) === spaces.selected,
		)
		.map(({ cwd, name, type }) => ({
			key: cwd,
			label: name ?? pathBasename(cwd),
			iconClassName: isSshProjectUri(cwd) ? REMOTE_PROJECT_ICON : PROJECT_TYPE_ICONS[type],
		}));
	// 批量项目只在主工作空间、按项目分组时出现在侧栏里。
	if (grouping === "project" && spaces.selected === MAIN_SPACE) {
		for (const { id, name, tasks } of batchProjects) {
			if (tasks.some((task) => task.sessionPath)) {
				entries.push({ key: id, label: name, iconClassName: PROJECT_TYPE_ICONS.batch });
			}
		}
	}
	const filtering = !conversationsShown || entries.some(({ key }) => hiddenProjects.has(key));

	return {
		filtering,
		menuItems: [
			{
				kind: "checkbox",
				id: "filter-conversations",
				label: t("sidebar.view.filterConversations"),
				iconClassName: NO_PROJECT_ICON,
				checked: conversationsShown,
				onCheckedChange: (checked) => setLayout(setSectionVisible(layout, "conversations", checked)),
			},
			...entries.map(
				({ key, label, iconClassName }): ContextMenuNode => ({
					kind: "checkbox",
					id: `filter-project-${key}`,
					label,
					iconClassName,
					checked: !hiddenProjects.has(key),
					onCheckedChange: (checked) => {
						const next = new Set(hiddenProjects);
						if (checked) next.delete(key);
						else next.add(key);
						setHiddenProjects(next);
					},
				}),
			),
			{ kind: "separator", id: "filter-reset-separator" },
			{
				kind: "item",
				id: "filter-reset",
				label: t("sidebar.view.filterShowAll"),
				disabled: !filtering,
				onSelect: () => {
					// 只恢复当前工作空间，别的空间各自的选择不动。
					const next = new Set(hiddenProjects);
					for (const { key } of entries) next.delete(key);
					setHiddenProjects(next);
					setLayout(setSectionVisible(layout, "conversations", true));
				},
			},
		],
	};
}
