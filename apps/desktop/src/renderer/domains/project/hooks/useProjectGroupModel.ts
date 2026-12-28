import { pathBasename } from "@shared/lib/utils";
import type { Project, ProjectType } from "@shared/store/atoms";
import {
	automationSessionLinksAtom,
	busySessionPathsAtom,
	conversationFilterTagId,
	conversationTagsAtom,
	defaultConversationFilterAtom,
	pinnedSessionPathsAtom,
	projectContextMenuAtom,
	renamingSessionPathAtom,
	scheduledSessionPathsAtom,
	sessionContextMenuAtom,
	sessionDisplayLabel,
} from "@shared/store/atoms";
import { pendingInteractionPathsAtom } from "@shared/store/pending-interactions-atoms";
import { isWorktreeRunCwd } from "@shared/store/project-atoms";
import { isSshProjectUri } from "@vetta/ssh-transport/project-uri";
import { DEFAULT_VISIBLE_SESSIONS } from "@vetta-org/theme-ui/project/types";
import { useAtomValue, useSetAtom } from "jotai";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import {
	type AutomationGroupRowFields,
	automationGroupContaining,
	collapseAutomationSessions,
	expandAutomationGroupRows,
} from "../services/automation-session-groups";
import { sessionTagColors } from "../services/session-tag-colors";
import {
	isSidebarConversationActive,
	type SidebarConversationInfo,
	sidebarConversationIdentity,
	sidebarConversationKey,
} from "../services/sidebar-conversation-projection";
import { buildSidebarSessionOrdering } from "../services/sidebar-session-order";
import { reuseUnchangedSessionViews } from "./stableSessionViews";
import { useSidebarSessionOrder } from "./useSidebarSessionOrder";

/** worktree 会话（ADR-0172）行首的分支图标。 */
export const WORKTREE_SESSION_ICON = "icon-[mdi--source-branch]";

function isWorktreeSession(session: SidebarConversationInfo, projectCwd: string): boolean {
	return session.kind === "conversation" && !!session.cwd && isWorktreeRunCwd(session.cwd, projectCwd);
}

export interface ProjectGroupSessionView extends AutomationGroupRowFields {
	key: string;
	path: string;
	label: string;
	active: boolean;
	renaming: boolean;
	running: boolean;
	/** 会话正等着用户处理；行内优先显示问号而不是旋转图标。 */
	waiting: boolean;
	scheduled: boolean;
	pinned: boolean;
	iconClassName?: string;
	tagColors?: readonly string[];
	titleExtra?: string;
	session: SidebarConversationInfo;
}

interface UseProjectGroupModelArgs {
	activeSessionPath: string;
	isActive?: boolean;
	isExpanded: boolean;
	onCollapse: (cwd: string) => void;
	onExpand: (cwd: string) => void;
	onNavigateProject: (cwd: string) => void;
	onNewSession: (cwd: string) => void;
	onRenameSession: (cwd: string, sessionPath: string, name: string) => void;
	onSelectSession: (cwd: string, session: SidebarConversationInfo) => void;
	project: Project;
	sessions: SidebarConversationInfo[];
}

export function useProjectGroupModel({
	activeSessionPath,
	isActive = false,
	isExpanded,
	onCollapse,
	onExpand,
	onNavigateProject,
	onNewSession,
	onRenameSession,
	onSelectSession,
	project,
	sessions,
}: UseProjectGroupModelArgs) {
	const { t } = useTranslation("project");
	const setContextMenu = useSetAtom(sessionContextMenuAtom);
	const setProjectContextMenu = useSetAtom(projectContextMenuAtom);
	const renamingSessionPath = useAtomValue(renamingSessionPathAtom);
	const setRenamingSessionPath = useSetAtom(renamingSessionPathAtom);
	const viewCacheRef = useRef(new Map<string, ProjectGroupSessionView>());
	const [showAllSessions, setShowAllSessions] = useState(false);
	const revealedActiveSessionRef = useRef<string | null>(null);
	const runningSessionPaths = useAtomValue(busySessionPathsAtom);
	const pendingInteractionPaths = useAtomValue(pendingInteractionPathsAtom);
	const pinnedSessionPaths = useAtomValue(pinnedSessionPathsAtom);
	const scheduledSessionPaths = useAtomValue(scheduledSessionPathsAtom);
	const scheduledBasenames = useMemo(() => {
		const basenames = new Set<string>();
		for (const path of scheduledSessionPaths) basenames.add(path.slice(path.lastIndexOf("/") + 1));
		return basenames;
	}, [scheduledSessionPaths]);
	const projectHasRunning = useMemo(
		() => sessions.some((session) => runningSessionPaths.has(session.path)),
		[sessions, runningSessionPaths],
	);
	// 有会话在等用户处理时优先报等待，项目行据此把运行点换成问号。
	const projectHasWaiting = useMemo(
		() => sessions.some((session) => pendingInteractionPaths.has(session.path)),
		[sessions, pendingInteractionPaths],
	);
	// 同一自动化「每次新建会话」产生的会话折叠成一行，排序与「显示更多」都按折叠后的行数算。
	const automationLinks = useAtomValue(automationSessionLinksAtom);
	const collapsed = useMemo(
		() => collapseAutomationSessions(sessions, automationLinks, pinnedSessionPaths),
		[automationLinks, pinnedSessionPaths, sessions],
	);
	const tags = useAtomValue(conversationTagsAtom);
	const tagColorById = useMemo(() => new Map(tags.tags.map((tag) => [tag.id, tag.color])), [tags.tags]);
	const filteringByTag = conversationFilterTagId(useAtomValue(defaultConversationFilterAtom)) !== null;
	const [expandedTaskIds, setExpandedTaskIds] = useState<ReadonlySet<string>>(() => new Set<string>());
	const sessionOrder = useSidebarSessionOrder();
	const ordering = useMemo(
		() =>
			buildSidebarSessionOrdering(
				collapsed.sessions,
				pinnedSessionPaths,
				DEFAULT_VISIBLE_SESSIONS,
				showAllSessions,
				sessionOrder,
			),
		[collapsed.sessions, pinnedSessionPaths, sessionOrder, showAllSessions],
	);

	useEffect(() => {
		if (!isExpanded) setShowAllSessions(false);
	}, [isExpanded]);

	const activeConversationKey = activeSessionPath ? `conversation:${activeSessionPath}` : "";
	// 换了排序方式，正在看的会话位置随之改变，需要按新顺序再判断一次是否要展开；
	// 同一排序下的普通刷新（运行状态变化等）不再重复展开，尊重用户手动收起。
	const revealDecisionKey = activeConversationKey ? `${sessionOrder.sort}|${activeConversationKey}` : "";
	useEffect(() => {
		if (!revealDecisionKey) {
			revealedActiveSessionRef.current = null;
			return;
		}
		if (revealedActiveSessionRef.current === revealDecisionKey) return;
		// 正在看的会话藏在会话组里时展开该组，并以组的位置判断是否要「显示更多」。
		const groupTaskId = automationGroupContaining(collapsed.groupsByHeadPath, activeSessionPath);
		const groupHeadPath = groupTaskId
			? [...collapsed.groupsByHeadPath].find(([, group]) => group.taskId === groupTaskId)?.[0]
			: undefined;
		const activeIndex = ordering.all.findIndex((session) =>
			groupHeadPath ? session.path === groupHeadPath : sidebarConversationKey(session) === activeConversationKey,
		);
		if (activeIndex < 0) return;
		revealedActiveSessionRef.current = revealDecisionKey;
		if (groupTaskId) setExpandedTaskIds((prev) => (prev.has(groupTaskId) ? prev : new Set(prev).add(groupTaskId)));
		const collapsedOrdering = buildSidebarSessionOrdering(
			collapsed.sessions,
			pinnedSessionPaths,
			DEFAULT_VISIBLE_SESSIONS,
			false,
			sessionOrder,
		);
		if (activeIndex >= collapsedOrdering.visible.length) setShowAllSessions(true);
	}, [
		activeConversationKey,
		revealDecisionKey,
		activeSessionPath,
		collapsed,
		ordering.all,
		pinnedSessionPaths,
		sessionOrder,
	]);

	const displayName = project.name ?? pathBasename(project.cwd);
	const projectType = project.type;
	const projectBadge = getProjectBadge(project, projectType, t);
	const isRemoteProject = isSshProjectUri(project.cwd);

	const sessionViews: ProjectGroupSessionView[] = useMemo(() => {
		const toView = (session: SidebarConversationInfo): ProjectGroupSessionView => {
			const identity = sidebarConversationIdentity(session, {
				conversationLabel: sessionDisplayLabel(session),
			});
			const isSessionActive = isSidebarConversationActive(session, activeSessionPath);
			const isRunning = runningSessionPaths.has(session.path);
			const isWaiting = pendingInteractionPaths.has(session.path);
			const isSchedule =
				scheduledSessionPaths.has(session.path) ||
				scheduledBasenames.has(session.path.slice(session.path.lastIndexOf("/") + 1));
			return {
				key: identity.key,
				path: session.path,
				label: identity.label,
				active: isSessionActive,
				pinned: pinnedSessionPaths.has(session.path),
				renaming: renamingSessionPath === session.path,
				running: isRunning,
				waiting: isWaiting,
				scheduled: isSchedule,
				iconClassName: isWorktreeSession(session, project.cwd) ? WORKTREE_SESSION_ICON : undefined,
				// 筛选中每行都是同一个标签，不再重复画色点。
				tagColors: filteringByTag ? undefined : sessionTagColors(tags, tagColorById, session.path),
				session,
			};
		};
		const next = expandAutomationGroupRows(
			ordering.visible.map(toView),
			collapsed.groupsByHeadPath,
			expandedTaskIds,
			toView,
		);
		// 未变的行还回旧引用，让下游行组件的 memo 生效。
		return reuseUnchangedSessionViews(viewCacheRef.current, next);
	}, [
		activeSessionPath,
		collapsed.groupsByHeadPath,
		expandedTaskIds,
		renamingSessionPath,
		runningSessionPaths,
		pendingInteractionPaths,
		pinnedSessionPaths,
		scheduledBasenames,
		scheduledSessionPaths,
		ordering.visible,
		project.cwd,
		filteringByTag,
		tagColorById,
		tags,
	]);

	// per-row 回调必须引用稳定，否则行组件的 memo 永远命中不了。
	const projectCwd = project.cwd;
	const collapse = useCallback(() => onCollapse(projectCwd), [onCollapse, projectCwd]);
	const expand = useCallback(() => onExpand(projectCwd), [onExpand, projectCwd]);
	const navigateProject = useCallback(() => onNavigateProject(projectCwd), [onNavigateProject, projectCwd]);
	const newSession = useCallback(() => onNewSession(projectCwd), [onNewSession, projectCwd]);
	const openProjectContextMenu = useCallback(
		(event: React.MouseEvent) => {
			event.preventDefault();
			setProjectContextMenu({ x: event.clientX, y: event.clientY, project });
		},
		[project, setProjectContextMenu],
	);
	const openSessionContextMenu = useCallback(
		(event: React.MouseEvent, session: SidebarConversationInfo) => {
			event.preventDefault();
			setContextMenu({
				x: event.clientX,
				y: event.clientY,
				session,
				allowMutations: true,
				canTag: true,
			});
		},
		[setContextMenu],
	);
	const renameDone = useCallback(() => setRenamingSessionPath(null), [setRenamingSessionPath]);
	const renameSessionByPath = useCallback(
		(session: SidebarConversationInfo, name: string) => {
			onRenameSession(projectCwd, session.path, name);
		},
		[onRenameSession, projectCwd],
	);
	const selectSessionByPath = useCallback(
		(session: SidebarConversationInfo) => onSelectSession(projectCwd, session),
		[onSelectSession, projectCwd],
	);
	const toggleShowAll = useCallback(() => setShowAllSessions((value) => !value), []);
	const toggleGroup = useCallback((taskId: string) => {
		setExpandedTaskIds((prev) => {
			const next = new Set(prev);
			if (!next.delete(taskId)) next.add(taskId);
			return next;
		});
	}, []);

	return {
		displayName,
		expanded: isExpanded,
		hasMoreSessions: ordering.hasMore,
		hasRunning: projectHasRunning,
		hasWaiting: projectHasWaiting,
		hiddenCount: ordering.hiddenCount,
		isActive,
		newSessionTitle: t("sidebar.nav.newSession"),
		noSessionsLabel: t("sidebar.projects.noSessions"),
		project,
		projectBadge,
		projectType,
		remote: isRemoteProject,
		sessionViews,
		showAllSessions,
		showMoreLabels: {
			collapse: t("sidebar.projects.collapseSessions"),
			expand: t("sidebar.projects.expandMore", { count: ordering.hiddenCount }),
		},
		actions: {
			collapse,
			expand,
			navigateProject,
			newSession,
			openProjectContextMenu,
			openSessionContextMenu,
			renameDone,
			renameSession: renameSessionByPath,
			selectSession: selectSessionByPath,
			toggleGroup,
			toggleShowAll,
		},
	};
}

function getProjectBadge(
	_project: Project,
	projectType: ProjectType,
	t: (key: "detail.typeBatch") => string,
): string | undefined {
	if (projectType === "normal") return undefined;
	return t("detail.typeBatch");
}
