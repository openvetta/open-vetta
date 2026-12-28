import type { SidebarSectionId } from "@shared/store/sidebar-sections";
import { MAIN_SPACE, selectedSpaceAtom } from "@shared/store/spaces";
import { motion, useReducedMotion } from "motion/react";
import { sidebarProjectsOpenAtom } from "@shared/store/atoms";
import { ProjectsLoadingView } from "@vetta-org/theme-ui/project/ProjectsLoadingView";
import { ProjectsPanelView } from "@vetta-org/theme-ui/project/ProjectsPanelView";
import {
	SidebarProjectDisclosureContent,
	SidebarProjectDisclosureTrigger,
} from "@vetta-org/theme-ui/project/SidebarProjectDisclosure";
import { cn } from "@vetta-org/ui/utils";
import { useAtom, useAtomValue } from "jotai";
import { type ReactNode, useId, useState } from "react";
import { useTranslation } from "react-i18next";
import { useConversationTagsSync } from "../../../../hooks/useConversationTagsSync";
import { AddProjectMenu } from "../../add-project/AddProjectMenu";
import { ArchivedSessionsSection } from "./ArchivedSessionsSection";
import { ClawSection } from "./ClawSection";
import { DefaultConversationSection } from "./DefaultConversationSection";
import { ProjectGroupsSection } from "./ProjectGroupsSection";
import { ProjectsPanelEmptyState } from "./ProjectsPanelEmptyState";
import { ProjectsPanelMenus } from "./ProjectsPanelMenus";
import type { ProjectsPanelProps } from "./types";
import { useProjectsPanelModel } from "./useProjectsPanelModel";

export function ProjectsPanel(props: ProjectsPanelProps): JSX.Element {
	const { t } = useTranslation("project");
	const model = useProjectsPanelModel(props);
	const spaceId = useAtomValue(selectedSpaceAtom);
	const reduceMotion = useReducedMotion();
	useConversationTagsSync();
	const [scrollEl, setScrollEl] = useState<HTMLDivElement | null>(null);
	const [projectsOpen, setProjectsOpen] = useAtom(sidebarProjectsOpenAtom);
	const projectsContentId = useId();

	const hasUserProjects = model.userProjects.length > 0 || model.batchProjects.length > 0;
	const byProject = model.sessionGrouping === "project";
	const projectsVisible = model.visibleSections.includes("projects");
	// 按状态分组时两类会话合在一个列表里，任一类要显示就得有这个列表。
	const conversationsVisible =
		model.visibleSections.includes("conversations") || (!byProject && projectsVisible);
	const showEmpty = !hasUserProjects && !model.defaultProject;

	const defaultCwd = model.defaultProject?.cwd;
	const newConversation = (): void => {
		if (defaultCwd) model.actions.defaultNewSession(defaultCwd);
	};

	const showEmptyProjectsSection = spaceId !== MAIN_SPACE && !hasUserProjects;
	const showStartCard =
		conversationsVisible &&
		!hasUserProjects &&
		!showEmptyProjectsSection &&
		!model.defaultSessionsLoading &&
		model.defaultSessions.length === 0 &&
		model.defaultConversationFilter === "conversation";
	// 「添加项目」必须始终可达（openvetta/open-vetta#94）：引导卡片不在时，
	// 没有项目也要露出带「+」的项目区标题。
	const showAddProjectHeader = !showStartCard && !model.defaultSessionsLoading;
	// 按状态分组时项目会话已并入「对话」列表，项目区整体收起，「添加项目」改挂在「对话」标题行。
	const showProjectsRegion =
		projectsVisible && byProject && (hasUserProjects || showEmptyProjectsSection || showAddProjectHeader);
	const conversationHeaderActions =
		projectsVisible && !byProject && (hasUserProjects || showAddProjectHeader) ? (
			<AddProjectMenu
				className="shrink-0"
				iconClassName="icon-[solar--add-folder-linear]"
				reveal={hasUserProjects ? "hover" : "always"}
			/>
		) : undefined;

	const defaultSection =
		conversationsVisible && model.defaultProject ? (
			<>
				<DefaultConversationSection
					activeSessionPath={model.activeSessionPath}
					defaultConversationFilter={model.defaultConversationFilter}
					headerActions={conversationHeaderActions}
					listClassName={props.defaultSessionListClassName}
					project={model.defaultProject}
					projectOrigins={model.defaultProjectOrigins}
					scrollParent={scrollEl}
					sessions={model.defaultSessions}
					sessionsLoading={model.defaultSessionsLoading}
					onNewSession={model.actions.defaultNewSession}
					onRenameSession={model.actions.renameSession}
					onSelectSession={model.actions.defaultSelectSession}
				/>
				{showStartCard && <ProjectsPanelEmptyState onNewConversation={newConversation} />}
			</>
		) : null;
	const archivedSection =
		model.archivedSessions.length > 0 ? (
			<ArchivedSessionsSection
				activeSessionPath={model.activeSessionPath}
				entries={model.archivedSessions}
				onSelectSession={model.actions.selectSession}
			/>
		) : null;
	const projectsSection = showProjectsRegion ? (
		<>
			<div className={cn("group relative z-20 flex items-center gap-1 pb-1 pr-1", props.projectsToolbarClassName)}>
				<SidebarProjectDisclosureTrigger
					contentId={projectsContentId}
					label={t("sidebar.projects.title")}
					open={projectsOpen}
					onOpenChange={setProjectsOpen}
				/>
				<div className="ml-auto flex shrink-0 items-center">
					<AddProjectMenu className="shrink-0" reveal={hasUserProjects ? "hover" : "always"} />
				</div>
			</div>
			<SidebarProjectDisclosureContent id={projectsContentId} open={projectsOpen}>
				<ProjectGroupsSection model={model} scrollParent={scrollEl} />
			</SidebarProjectDisclosureContent>
		</>
	) : null;
	const clawSection = model.clawProject ? (
		<ClawSection
			activeSessionPath={model.activeSessionPath}
			loading={model.projectSessionsLoading(model.clawProject.cwd)}
			project={model.clawProject}
			scrollParent={scrollEl}
			sessions={model.clawSessions}
			onRenameSession={model.actions.renameSession}
			onSelectSession={model.actions.defaultSelectSession}
		/>
	) : null;
	// 合并后的列表占「项目」「对话」里排在前面的那个位置。
	const mergedSlot = model.visibleSections.find((id) => id === "projects" || id === "conversations");
	const sectionContent: Record<SidebarSectionId, ReactNode> = {
		projects: byProject ? projectsSection : mergedSlot === "projects" ? defaultSection : null,
		conversations: byProject || mergedSlot === "conversations" ? defaultSection : null,
		claw: clawSection,
		archived: archivedSection,
	};
	const sections = model.visibleSections
		.filter((id) => sectionContent[id] !== null)
		.map((id) => ({
			key: id,
			content: sectionContent[id],
			tourAnchor:
				sectionContent[id] === defaultSection
					? "sidebar-conversations"
					: id === "projects"
						? "sidebar-projects"
						: undefined,
		}));

	if (model.projectsLoading) return <ProjectsLoadingView />;

	return (
		<motion.div key={spaceId} className="flex min-h-0 flex-1 flex-col" initial={reduceMotion ? false : { opacity: 0, y: 3 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.15 }}>
		<ProjectsPanelView
			emptyState={<ProjectsPanelEmptyState onNewConversation={newConversation} />}
			menus={<ProjectsPanelMenus model={model} />}
			onScrollRef={setScrollEl}
			scrollElement={scrollEl}
			quickScrollLabels={{
				bottom: t("sidebar.projects.scrollToBottom"),
				top: t("sidebar.projects.scrollToTop"),
			}}
			sections={sections}
			showEmpty={showEmpty}
		/>
		</motion.div>
	);
}
