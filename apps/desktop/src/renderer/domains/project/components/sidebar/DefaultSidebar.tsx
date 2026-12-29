import { formatShortcut } from "@shared/lib/platform";
import { DefaultSidebar as ThemeDefaultSidebar } from "@vetta-org/theme-ui/sidebar/DefaultSidebar";
import { useTranslation } from "react-i18next";
import type { SidebarModel, SidebarProps } from "./types";
import { SIDEBAR_BOTTOM_BAR_OVERLAY } from "./bottom-bar-layout";
import { SidebarBottomBar } from "./SidebarBottomBar";
import { ProjectsPanel } from "./projects/panel/ProjectsPanel";
import { SidebarTopBar } from "./SidebarTopBar";
import { useDeferredSidebarProjects } from "./useDeferredSidebarProjects";

interface DefaultSidebarProps {
	classNames?: SidebarProps["classNames"];
	model: SidebarModel;
	onOpenSession: SidebarProps["onOpenSession"];
}

/**
 * Desktop default sidebar: props-driven shell from theme-ui + host-owned section trees.
 */
export function DefaultSidebar({ classNames, model, onOpenSession }: DefaultSidebarProps): JSX.Element {
	const { t } = useTranslation("project");
	// 展开动画期间先不挂重子树，见 useDeferredSidebarProjects。
	const projectsReady = useDeferredSidebarProjects();
	return (
		<ThemeDefaultSidebar
			classNames={classNames}
			model={model}
			navCustomizeLabels={{
				pinnedTitle: t("sidebar.nav.customize"),
				moreTitle: t("sidebar.nav.more"),
				pin: t("sidebar.nav.pin"),
				unpin: t("sidebar.nav.unpin"),
				pinFull: t("sidebar.nav.pinFull"),
				reset: t("sidebar.nav.reset"),
				reorderHint: t("sidebar.view.sectionReorderHint", { keys: `${formatShortcut("alt")} ↑/↓` }),
			}}
			topBar={
				<SidebarTopBar
					className="sidebar-top-bar"
					classNames={{
						actions: classNames?.topBarActions,
						brand: classNames?.topBarBrand,
						collapseButton: classNames?.topBarCollapseButton,
					}}
					floating={model.floating}
					onCollapse={model.actions.collapse}
				/>
			}
			projects={
				projectsReady ? (
					<ProjectsPanel
						defaultSessionListClassName={classNames?.projectsList}
						projectsToolbarClassName={classNames?.projectsToolbar}
						onOpenSession={onOpenSession}
					/>
				) : null
			}
			bottomBarOverlay={SIDEBAR_BOTTOM_BAR_OVERLAY}
			bottomBar={<SidebarBottomBar classNames={{ settings: classNames?.bottomBarSettings }} />}
		/>
	);
}
