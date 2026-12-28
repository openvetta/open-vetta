import { useBatchTasks } from "@domains/batch-tasks/hooks/useBatchTasks";
import { pathBasename } from "@shared/lib/utils";
import type { Project, SessionInfo } from "@shared/store/atoms";
import {
	activeSessionAtom,
	archivedSessionPathsAtom,
	batchProjectsAtom,
	confirmDialogAtom,
	conversationFilterTagId,
	conversationTagsAtom,
	defaultConversationCwdAtom,
	defaultConversationFilterAtom,
	defaultImConversationCwdAtom,
	expandedBatchProjectsAtom,
	inlineFilePreviewAtom,
	pendingSessionOpenAtom,
	sidebarSessionViewAtom,
} from "@shared/store/atoms";
import { forgetRemovedSessionReferences } from "@shared/store/session-reference-cleanup";
import {
	type SidebarSectionId,
	sidebarHiddenProjectsAtom,
	sidebarSectionLayoutAtom,
	sidebarStatusSectionLayoutAtom,
} from "@shared/store/sidebar-sections";
import { MAIN_SPACE, spaceOf, spacesAtom } from "@shared/store/spaces";
import { useMatches, useNavigate } from "@tanstack/react-router";
import { useAtom, useAtomValue, useSetAtom, useStore } from "jotai";
import { selectAtom } from "jotai/utils";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { conversationTagIds } from "../../../../../../../shared/conversation-tags";
import { resolveProjectGoneCleanup } from "../../../../hooks/project-gone-cleanup";
import { resolveSessionOpenTarget } from "../../../../hooks/session-open-target";
import { useFlatSidebarConversations } from "../../../../hooks/useFlatSidebarConversations";
import { useProjects } from "../../../../hooks/useProjects";
import { rememberSpaceLocation } from "../../../../hooks/useSpaceNavigation";
import {
	projectSidebarConversations,
	type SidebarConversationInfo,
} from "../../../../services/sidebar-conversation-projection";
import { resolveSidebarSelectionState } from "./sidebar-selection-state";
import type { ArchivedSidebarSessionEntry, BatchProjectEntry, ProjectsPanelModel, ProjectsPanelProps } from "./types";
import { useSidebarSelectionIntent } from "./useSidebarSelectionIntent";

const EMPTY_SESSIONS: SessionInfo[] = [];
const EMPTY_BATCH_PROJECTS: BatchProjectEntry[] = [];
const EMPTY_CONVERSATIONS: SidebarConversationInfo[] = [];

/**
 * 侧栏只关心当前会话的 path / cwd。订阅 activeSession 整个对象会让 session 上任何字段
 * 变动（token 计数、运行状态）都把整块项目面板重渲染一遍。
 */
const activeSessionPathAtom = selectAtom(activeSessionAtom, (session) => session?.sessionPath ?? "");
const activeSessionCwdAtom = selectAtom(activeSessionAtom, (session) => session?.cwd ?? "");
const pendingSessionPathAtom = selectAtom(pendingSessionOpenAtom, (session) => session?.sessionPath ?? "");

export function useProjectsPanelModel({
	onOpenSession,
}: Pick<ProjectsPanelProps, "onOpenSession">): ProjectsPanelModel {
	const { t } = useTranslation("project");
	const {
		projects,
		projectsInitialized,
		sessionsMap,
		sessionLoadingCwds,
		expandedProjects,
		expandProject,
		collapseProject,
		deleteSession,
		renameSession,
		archiveProject,
		removeProject,
		loadSessions,
		removeArchivedSessions,
		removePinnedSessions,
	} = useProjects();
	const archivedSessionPaths = useAtomValue(archivedSessionPathsAtom);
	const activeSessionPathValue = useAtomValue(activeSessionPathAtom);
	const pendingSessionPath = useAtomValue(pendingSessionPathAtom);
	const activeSessionCwd = useAtomValue(activeSessionCwdAtom);
	const store = useStore();
	const spaces = useAtomValue(spacesAtom);
	const imCwd = useAtomValue(defaultImConversationCwdAtom);
	const setActiveSession = useSetAtom(activeSessionAtom);
	const setInlineFilePreview = useSetAtom(inlineFilePreviewAtom);
	const setConfirm = useSetAtom(confirmDialogAtom);
	const navigate = useNavigate();
	const matches = useMatches();
	const currentPath = matches[matches.length - 1]?.pathname ?? "/";
	const routeParams = matches[matches.length - 1]?.params as { path?: string; cwd?: string } | undefined;
	const viewerSessionPath = routeParams?.path ? decodeURIComponent(routeParams.path) : "";
	/** `/project/$cwd` 与 `/new-session/$cwd` 的参数值本身是编码过的（见导航处的 encodeURIComponent）。 */
	const routeCwd = routeParams?.cwd ? decodeURIComponent(routeParams.cwd) : "";
	const { fallbackSelection, settledSelection } = resolveSidebarSelectionState({
		currentPath,
		activeSessionPath: activeSessionPathValue,
		pendingSessionPath,
		viewerSessionPath,
	});
	const { selectionIntent: sidebarSelectionIntent, selectAfterPaint } = useSidebarSelectionIntent(settledSelection);
	const selectedSession = sidebarSelectionIntent ?? fallbackSelection;
	const activeSessionPath = selectedSession?.path ?? "";
	const batchProjects = useAtomValue(batchProjectsAtom);
	const [expandedBatchProjects, setExpandedBatchProjects] = useAtom(expandedBatchProjectsAtom);
	const { deleteTask: deleteBatchTask, deleteProject: deleteBatchProject } = useBatchTasks();
	const defaultConversationFilter = useAtomValue(defaultConversationFilterAtom);
	const tagFilterId = conversationFilterTagId(defaultConversationFilter);
	const tags = useAtomValue(conversationTagsAtom);
	const { grouping: sessionGrouping } = useAtomValue(sidebarSessionViewAtom);
	const projectSectionLayout = useAtomValue(sidebarSectionLayoutAtom);
	const statusSectionLayout = useAtomValue(sidebarStatusSectionLayoutAtom);
	const hiddenProjects = useAtomValue(sidebarHiddenProjectsAtom);
	const conversationsShown = !projectSectionLayout.hidden.includes("conversations");
	const sectionLayout = sessionGrouping === "status" ? statusSectionLayout : projectSectionLayout;
	// Claw 会话不归属任何自建工作空间，只在主工作空间显示。
	const visibleSections = useMemo<SidebarSectionId[]>(() => {
		const sections = sectionLayout.order.filter(
			(id) =>
				!sectionLayout.hidden.includes(id) && (id !== "claw" || (spaces.selected === MAIN_SPACE && imCwd !== "")),
		);
		// 按状态分组时项目和对话合成的列表固定在最上面，占「对话」这一段。
		return sessionGrouping === "status" ? ["conversations", ...sections] : sections;
	}, [imCwd, sectionLayout, sessionGrouping, spaces.selected]);
	const clawVisible = visibleSections.includes("claw");
	const clawProject = useMemo<Project | undefined>(
		() => (clawVisible ? { cwd: imCwd, name: "Claw", type: "normal", isDefault: true, sessionCount: 0 } : undefined),
		[clawVisible, imCwd],
	);
	const defaultConversationCwd = useAtomValue(defaultConversationCwdAtom);

	const expandBatchProject = useCallback(
		(cwd: string) => {
			setExpandedBatchProjects((prev) => {
				if (prev.has(cwd)) return prev;
				const next = new Set(prev);
				next.add(cwd);
				return next;
			});
		},
		[setExpandedBatchProjects],
	);

	const collapseBatchProject = useCallback(
		(cwd: string) => {
			setExpandedBatchProjects((prev) => {
				if (!prev.has(cwd)) return prev;
				const next = new Set(prev);
				next.delete(cwd);
				return next;
			});
		},
		[setExpandedBatchProjects],
	);

	const visibleBatchProjects = useMemo(
		() => batchProjects.filter((project) => project.tasks.some((task) => task.sessionPath)),
		[batchProjects],
	);

	const batchAsProjects = useMemo<BatchProjectEntry[]>(
		() =>
			visibleBatchProjects.map((batchProject) => {
				const tasksWithSession = batchProject.tasks.filter((task) => task.sessionPath);
				return {
					project: {
						cwd: batchProject.id,
						name: batchProject.name,
						sessionCount: tasksWithSession.length,
						type: "batch",
					},
					sessions: tasksWithSession.map((task) => ({
						kind: "conversation" as const,
						id: task.id,
						path: task.sessionPath!,
						cwd: task.cwd,
						name: task.name || undefined,
						firstMessage: task.name || task.id,
						modifiedAt: task.updatedAt,
					})),
				};
			}),
		[visibleBatchProjects],
	);

	const defaultProject = useMemo(() => projects.find((project) => project.isDefault), [projects]);
	const defaultSessionsCwd = defaultProject?.cwd;
	const userProjects = useMemo(
		() => projects.filter((project) => project.type !== "batch" && !project.isDefault),
		[projects],
	);
	// 切换工作空间只换这里的可见集合；放进 return 里现算会让每个项目行都拿到新数组，
	// 随便一次 atom 变动就把整块侧栏重渲染一遍。
	const visibleUserProjects = useMemo(
		() => userProjects.filter(({ cwd }) => spaceOf(spaces, { kind: "project", key: cwd }) === spaces.selected),
		[spaces, userProjects],
	);
	// 「过滤」只影响列表里显示什么；空状态等判断仍看工作空间里实际有没有项目。
	const shownUserProjects = useMemo(
		() =>
			hiddenProjects.size === 0
				? visibleUserProjects
				: visibleUserProjects.filter(({ cwd }) => !hiddenProjects.has(cwd)),
		[hiddenProjects, visibleUserProjects],
	);
	const visibleSpaceBatchProjects = useMemo(
		() => (spaces.selected === MAIN_SPACE ? batchAsProjects : EMPTY_BATCH_PROJECTS),
		[batchAsProjects, spaces.selected],
	);

	const navigateProject = useCallback(
		(cwd: string) => {
			void (async () => {
				setInlineFilePreview(null);
				await navigate({ to: "/project/$cwd", params: { cwd: encodeURIComponent(cwd) } });
				setActiveSession(null);
			})();
		},
		[navigate, setActiveSession, setInlineFilePreview],
	);

	const newSession = useCallback(
		(cwd: string) => {
			void navigate({ to: "/new-session/$cwd", params: { cwd: encodeURIComponent(cwd) } });
		},
		[navigate],
	);

	/**
	 * 标签档下新建的会话会继承当前标签（见 applyActiveTagFilterToNewConversation），
	 * 所以档位保持不动：切回「对话」反而会把用户从自己选的标签视图里踢出去。
	 */
	const defaultNewSession = newSession;

	// sessionsMap 每次 listSessions 回填都会换 Map 引用。openSessionByTarget 作为
	// onSelectSession 传进每个 memo 的 ProjectGroup，若直接依赖 sessionsMap，任意一次
	// 回填都会击穿所有项目组的 memo。事件回调只在点击时才需要最新值，走 ref 读取。
	const sessionsMapRef = useRef(sessionsMap);
	useEffect(() => {
		sessionsMapRef.current = sessionsMap;
	}, [sessionsMap]);
	const openInteractiveSession = useCallback(
		async (cwd: string, path: string, executionMode?: Parameters<ProjectsPanelProps["onOpenSession"]>[2]) => {
			const previousPath = store.get(activeSessionAtom)?.sessionPath;
			if (executionMode === undefined) await onOpenSession(cwd, path);
			else await onOpenSession(cwd, path, executionMode);
			const activePath = store.get(activeSessionAtom)?.sessionPath;
			if (!activePath) return false;
			return activePath === previousPath ? undefined : ({ kind: "conversation", path: activePath } as const);
		},
		[onOpenSession, store],
	);

	const openSessionByTarget = useCallback(
		(cwd: string, path: string) => {
			const target = resolveSessionOpenTarget(sessionsMapRef.current.get(cwd), path);
			if (target === "unavailable") return;
			if (target === "viewer") {
				selectAfterPaint({ kind: "conversation", path }, () =>
					(async () => {
						rememberSpaceLocation(store, { kind: "conversation", cwd, path, viewer: true });
						await navigate({ to: "/viewer/$path", params: { path: encodeURIComponent(path) } });
					})(),
				);
				return;
			}
			selectAfterPaint({ kind: "conversation", path }, () => openInteractiveSession(cwd, path));
		},
		[navigate, openInteractiveSession, selectAfterPaint, store],
	);

	const selectSidebarSession = useCallback(
		(cwd: string, session: SidebarConversationInfo) => openSessionByTarget(cwd, session.path),
		[openSessionByTarget],
	);

	const selectBatchSession = useCallback(
		(_cwd: string, session: SidebarConversationInfo) => {
			const task = visibleBatchProjects
				.flatMap((project) => project.tasks)
				.find((item) => item.sessionPath === session.path);
			if (!task) return;
			selectAfterPaint({ kind: "conversation", path: session.path }, () =>
				openInteractiveSession(task.cwd, session.path, task.executionMode),
			);
		},
		[openInteractiveSession, selectAfterPaint, visibleBatchProjects],
	);

	// 对话、Claw 与项目区共用同一套判定；cwd 由各分段逐层传下，
	// 保证查 access 用的是会话真正所属的 cwd。
	const defaultSelectSession = selectSidebarSession;

	const deletePanelSession = useCallback(
		(session: SidebarConversationInfo) => {
			const wasActive = activeSessionPathValue === session.path;
			const goToProjectDetail = (projectCwd: string): void => {
				if (!wasActive) return;
				setActiveSession(null);
				if (currentPath === "/") {
					void navigate({ to: "/new-session/$cwd", params: { cwd: encodeURIComponent(projectCwd) } });
				}
			};
			const batchMatch = batchProjects.find((project) =>
				project.tasks.some((task) => task.sessionPath === session.path),
			);
			if (batchMatch) {
				const task = batchMatch.tasks.find((item) => item.sessionPath === session.path);
				if (task) {
					void deleteBatchTask(batchMatch.id, task.id);
					goToProjectDetail(batchMatch.id);
					return;
				}
			}
			void deleteSession(session.cwd, session.path);
			goToProjectDetail(session.cwd);
		},
		[activeSessionPathValue, batchProjects, deleteBatchTask, deleteSession, setActiveSession, currentPath, navigate],
	);

	const renamePanelSession = useCallback(
		(cwd: string, sessionPath: string, name: string) => {
			void renameSession(cwd, sessionPath, name);
		},
		[renameSession],
	);

	const cleanupAfterProjectGone = useCallback(
		(projectCwd: string, sessionPathsInProject: string[]) => {
			const { clearActiveSession, navigation } = resolveProjectGoneCleanup(projectCwd, sessionPathsInProject, {
				currentPath,
				routeCwd,
				routeSessionPath: viewerSessionPath,
				activeSessionCwd,
				activeSessionPath: activeSessionPathValue,
				defaultConversationCwd,
			});
			if (clearActiveSession) setActiveSession(null);
			if (navigation.kind === "new-session") {
				void navigate({ to: "/new-session/$cwd", params: { cwd: encodeURIComponent(navigation.cwd) } });
				return;
			}
			if (navigation.kind === "home") void navigate({ to: "/" });
		},
		[
			activeSessionCwd,
			activeSessionPathValue,
			setActiveSession,
			currentPath,
			routeCwd,
			viewerSessionPath,
			defaultConversationCwd,
			navigate,
		],
	);

	const confirmDeleteBatchProject = useCallback(
		(batch: (typeof batchProjects)[number]) => {
			const taskPaths = batch.tasks.map((task) => task.sessionPath).filter((path): path is string => Boolean(path));
			setConfirm({
				title: t("sidebar.dialogs.deleteBatchTitle"),
				message: t("sidebar.dialogs.deleteBatchMessage", { name: batch.name }),
				confirmLabel: t("sidebar.dialogs.deleteConfirm"),
				variant: "danger",
				onConfirm: async () => {
					await deleteBatchProject(batch.id);
					cleanupAfterProjectGone(batch.id, taskPaths);
				},
			});
		},
		[cleanupAfterProjectGone, deleteBatchProject, setConfirm, t],
	);

	const removePanelProject = useCallback(
		(cwd: string) => {
			const batch = batchProjects.find((project) => project.id === cwd);
			if (batch) {
				confirmDeleteBatchProject(batch);
				return;
			}
			const project = projects.find((item) => item.cwd === cwd);
			const displayName = project?.name ?? pathBasename(cwd);
			const sessionPaths = (sessionsMap.get(cwd) ?? []).map((session) => session.path);
			setConfirm({
				title: t("sidebar.dialogs.removeTitle"),
				message: t("sidebar.dialogs.removeMessage", { name: displayName }),
				confirmLabel: t("sidebar.dialogs.removeConfirm"),
				variant: "default",
				onConfirm: async () => {
					await removeProject(cwd);
					cleanupAfterProjectGone(cwd, sessionPaths);
				},
			});
		},
		[
			batchProjects,
			confirmDeleteBatchProject,
			projects,
			sessionsMap,
			setConfirm,
			t,
			removeProject,
			cleanupAfterProjectGone,
		],
	);

	const clearConversation = useCallback(
		(cwd: string) => {
			const spaceId = store.get(spacesAtom).selected;
			const allSessions = (sessionsMap.get(cwd) ?? []).filter(
				(session) => spaceOf(store.get(spacesAtom), { kind: "conversation", key: session.path }) === spaceId,
			);
			setConfirm({
				title: t("sidebar.dialogs.clearConversationTitle"),
				message: t("sidebar.dialogs.clearConversationMessage", { count: allSessions.length }),
				confirmLabel: t("sidebar.dialogs.clearConfirm"),
				variant: "danger",
				onConfirm: async () => {
					const current = store.get(spacesAtom);
					const paths = allSessions.filter(
						(session) => spaceOf(current, { kind: "conversation", key: session.path }) === spaceId,
					);
					const running = new Set(await window.vetta.session.listRunning());
					if (paths.some(({ path }) => running.has(path))) return;
					if (spaceId === MAIN_SPACE && Object.keys(current.conversations).length === 0) {
						await window.vetta.session.clearDefaultConversation("conversation");
					} else {
						for (const session of paths) await window.vetta.session.delete(session.path);
					}
					const removedPaths = new Set(paths.map((session) => session.path));
					forgetRemovedSessionReferences(store, removedPaths);
					removePinnedSessions(removedPaths);
					removeArchivedSessions?.(removedPaths);
					if (
						removedPaths.has(activeSessionPathValue) ||
						(spaceId === MAIN_SPACE && activeSessionCwd === cwd && !removedPaths.size)
					) {
						setActiveSession(null);
						void navigate({
							to: "/new-session/$cwd",
							params: { cwd: encodeURIComponent(cwd) },
						});
					}
					await loadSessions(cwd);
				},
			});
		},
		[
			setConfirm,
			sessionsMap,
			activeSessionPathValue,
			activeSessionCwd,
			setActiveSession,
			navigate,
			loadSessions,
			removeArchivedSessions,
			removePinnedSessions,
			store,
			t,
		],
	);

	const clearClaw = useCallback(() => {
		const imSessions = sessionsMap.get(imCwd) ?? [];
		setConfirm({
			title: t("sidebar.dialogs.clearClawTitle"),
			message: t("sidebar.dialogs.clearClawMessage", { count: imSessions.length }),
			confirmLabel: t("sidebar.dialogs.clearConfirm"),
			variant: "danger",
			onConfirm: async () => {
				await window.vetta.session.clearDefaultConversation("claw");
				const removedPaths = new Set(imSessions.map((session) => session.path));
				forgetRemovedSessionReferences(store, removedPaths);
				removePinnedSessions(removedPaths);
				removeArchivedSessions?.(removedPaths);
				if (removedPaths.has(activeSessionPathValue)) {
					setActiveSession(null);
					void navigate({
						to: "/new-session/$cwd",
						params: { cwd: encodeURIComponent(defaultConversationCwd) },
					});
				}
				if (imCwd) await loadSessions(imCwd);
			},
		});
	}, [
		setConfirm,
		sessionsMap,
		imCwd,
		defaultConversationCwd,
		activeSessionPathValue,
		setActiveSession,
		navigate,
		loadSessions,
		removeArchivedSessions,
		removePinnedSessions,
		store,
		t,
	]);

	const activeProjectCandidates = useMemo(() => {
		if (!currentPath.startsWith("/project/")) return new Set<string>();
		const raw = currentPath.slice("/project/".length);
		if (!raw) return new Set<string>();
		const variants = new Set<string>([raw]);
		let value = raw;
		for (let i = 0; i < 3; i++) {
			try {
				const decoded = decodeURIComponent(value);
				if (decoded === value) break;
				variants.add(decoded);
				value = decoded;
			} catch {
				break;
			}
		}
		return variants;
	}, [currentPath]);

	const isProjectActive = useCallback((cwd: string) => activeProjectCandidates.has(cwd), [activeProjectCandidates]);

	useEffect(() => {
		if (clawVisible) void loadSessions(imCwd);
	}, [clawVisible, imCwd, loadSessions]);

	const ordinaryDefaultSessions = defaultSessionsCwd
		? (sessionsMap.get(defaultSessionsCwd) ?? EMPTY_SESSIONS)
		: EMPTY_SESSIONS;
	const allDefaultSessions = useMemo(
		() =>
			projectSidebarConversations(ordinaryDefaultSessions).filter(
				(session) => spaceOf(spaces, { kind: "conversation", key: session.path }) === spaces.selected,
			),
		[ordinaryDefaultSessions, spaces],
	);
	const defaultSessions = useMemo(
		() =>
			archivedSessionPaths.size === 0
				? allDefaultSessions
				: allDefaultSessions.filter((session) => !archivedSessionPaths.has(session.path)),
		[allDefaultSessions, archivedSessionPaths],
	);
	const allClawSessions = useMemo(
		() => (clawVisible ? projectSidebarConversations(sessionsMap.get(imCwd) ?? EMPTY_SESSIONS) : []),
		[clawVisible, imCwd, sessionsMap],
	);
	const clawSessions = useMemo(
		() => allClawSessions.filter((session) => !archivedSessionPaths.has(session.path)),
		[allClawSessions, archivedSessionPaths],
	);
	const allProjectSidebarSessions = useMemo(() => {
		const result = new Map<string, SidebarConversationInfo[]>();
		for (const project of userProjects) {
			result.set(project.cwd, projectSidebarConversations(sessionsMap.get(project.cwd) ?? EMPTY_SESSIONS));
		}
		return result;
	}, [userProjects, sessionsMap]);
	const projectSidebarSessions = useMemo(() => {
		if (archivedSessionPaths.size === 0) return allProjectSidebarSessions;
		const result = new Map<string, SidebarConversationInfo[]>();
		for (const [cwd, sessions] of allProjectSidebarSessions) {
			result.set(
				cwd,
				sessions.filter((session) => !archivedSessionPaths.has(session.path)),
			);
		}
		return result;
	}, [allProjectSidebarSessions, archivedSessionPaths]);
	const archivedSessions = useMemo<ArchivedSidebarSessionEntry[]>(() => {
		if (archivedSessionPaths.size === 0) return [];
		const entries: ArchivedSidebarSessionEntry[] = [];
		const seen = new Set<string>();
		const defaultCwdValue = defaultSessionsCwd ?? "";
		for (const { sessions, cwd, allowMutations } of [
			// 按项目分组时「已归档」是独立的一段，不随「对话列表」一起隐藏。
			{
				sessions: conversationsShown || sessionGrouping === "project" ? allDefaultSessions : EMPTY_CONVERSATIONS,
				cwd: defaultCwdValue,
				allowMutations: true,
			},
			{ sessions: allClawSessions, cwd: imCwd, allowMutations: false },
		]) {
			for (const session of sessions) {
				const archivedAt = archivedSessionPaths.get(session.path);
				if (archivedAt === undefined || seen.has(session.path)) continue;
				seen.add(session.path);
				entries.push({ archivedAt, allowMutations, cwd, session });
			}
		}
		for (const project of shownUserProjects) {
			const projectLabel = project.name ?? pathBasename(project.cwd);
			for (const session of allProjectSidebarSessions.get(project.cwd) ?? []) {
				const archivedAt = archivedSessionPaths.get(session.path);
				if (archivedAt === undefined || seen.has(session.path)) continue;
				seen.add(session.path);
				entries.push({
					archivedAt,
					allowMutations: true,
					cwd: project.cwd,
					projectLabel,
					session,
				});
			}
		}
		entries.sort((a, b) => b.archivedAt - a.archivedAt);
		return entries;
	}, [
		allClawSessions,
		allDefaultSessions,
		allProjectSidebarSessions,
		archivedSessionPaths,
		conversationsShown,
		defaultSessionsCwd,
		imCwd,
		sessionGrouping,
		shownUserProjects,
	]);
	// 存在已归档会话但尚未在已加载列表中找到时，首帧绘制后补读未展开的项目，避免重启后丢失已归档入口。
	const requestedArchivedCwdsRef = useRef(new Set<string>());
	useEffect(() => {
		if (archivedSessionPaths.size === 0) {
			requestedArchivedCwdsRef.current.clear();
			return;
		}
		const loadedPaths = new Set<string>();
		for (const sessions of sessionsMap.values()) {
			for (const session of sessions) loadedPaths.add(session.path);
		}
		let hasUnresolved = false;
		for (const path of archivedSessionPaths.keys()) {
			if (!loadedPaths.has(path)) {
				hasUnresolved = true;
				break;
			}
		}
		if (!hasUnresolved) return;
		for (const { cwd } of visibleUserProjects) {
			if (sessionsMap.has(cwd) || requestedArchivedCwdsRef.current.has(cwd)) continue;
			requestedArchivedCwdsRef.current.add(cwd);
			void loadSessions(cwd, true);
		}
	}, [archivedSessionPaths, loadSessions, sessionsMap, visibleUserProjects]);
	const matchesTag = useCallback(
		(session: SidebarConversationInfo) =>
			tagFilterId === null || conversationTagIds(tags, session.path).includes(tagFilterId),
		[tagFilterId, tags],
	);
	// 筛选中只留有匹配会话的项目；没有筛选时直接沿用原数组，不打断各项目组的 memo。
	const filterGroups = useCallback(
		(groups: BatchProjectEntry[]): BatchProjectEntry[] =>
			tagFilterId === null
				? groups
				: groups
						.map(({ project, sessions }) => ({ project, sessions: sessions.filter(matchesTag) }))
						.filter(({ sessions }) => sessions.length > 0),
		[matchesTag, tagFilterId],
	);
	const projectGroups = useMemo(
		() =>
			filterGroups(
				shownUserProjects.map((project) => ({
					project,
					sessions: projectSidebarSessions.get(project.cwd) ?? EMPTY_CONVERSATIONS,
				})),
			),
		[filterGroups, projectSidebarSessions, shownUserProjects],
	);
	const batchGroups = useMemo(
		() => filterGroups(visibleSpaceBatchProjects.filter(({ project }) => !hiddenProjects.has(project.cwd))),
		[filterGroups, hiddenProjects, visibleSpaceBatchProjects],
	);
	// 筛选中默认全部展开，否则只看到项目名、看不到结果；此间的折叠是临时的，不改用户原来的展开状态。
	const [collapsedInFilter, setCollapsedInFilter] = useState<ReadonlySet<string>>(() => new Set<string>());
	const [prevTagFilterId, setPrevTagFilterId] = useState(tagFilterId);
	if (prevTagFilterId !== tagFilterId) {
		setPrevTagFilterId(tagFilterId);
		setCollapsedInFilter(new Set());
	}
	const setExpandedInFilter = useCallback((cwd: string, expanded: boolean) => {
		setCollapsedInFilter((prev) => {
			const next = new Set(prev);
			if (expanded) next.delete(cwd);
			else next.add(cwd);
			return next;
		});
	}, []);
	const expandInFilter = useCallback((cwd: string) => setExpandedInFilter(cwd, true), [setExpandedInFilter]);
	const collapseInFilter = useCallback((cwd: string) => setExpandedInFilter(cwd, false), [setExpandedInFilter]);
	const filtering = tagFilterId !== null;
	const flatConversations = useFlatSidebarConversations({
		enabled: sessionGrouping === "status",
		loadAll: sessionGrouping === "status" || tagFilterId !== null,
		defaultSessions: conversationsShown ? defaultSessions : EMPTY_CONVERSATIONS,
		projects: shownUserProjects,
		projectSessions: projectSidebarSessions,
		sessionsMap,
		loadSessions,
	});
	const defaultSessionsLoaded = Boolean(defaultSessionsCwd && sessionsMap.has(defaultSessionsCwd));

	return {
		activeSessionPath,
		archivedSessions: filtering ? archivedSessions.filter(({ session }) => matchesTag(session)) : archivedSessions,
		batchGroups,
		batchProjects: visibleSpaceBatchProjects,
		defaultConversationFilter,
		defaultProject,
		defaultProjectOrigins: flatConversations?.projectOrigins,
		defaultSessions: flatConversations?.sessions ?? defaultSessions,
		clawProject,
		clawSessions,
		filteringByTag: filtering,
		defaultMatchCount: filtering ? defaultSessions.filter(matchesTag).length : defaultSessions.length,
		isProjectExpanded: (cwd) =>
			filtering ? !collapsedInFilter.has(cwd) : expandedProjects.has(cwd) || expandedBatchProjects.has(cwd),
		projectGroups,
		visibleSections,
		defaultSessionsLoading: Boolean(
			defaultSessionsCwd && sessionLoadingCwds.has(defaultSessionsCwd) && !defaultSessionsLoaded,
		),
		userProjects: visibleUserProjects,
		projectSessions: (cwd) => projectSidebarSessions.get(cwd) ?? [],
		projectSessionsLoading: (cwd) => !sessionsMap.has(cwd) && sessionLoadingCwds.has(cwd),
		projectsLoading: !projectsInitialized,
		sessionGrouping,
		actions: {
			archiveProject: (cwd) => {
				void archiveProject(cwd);
			},
			batchNewSession: newSession,
			clearClaw,
			clearConversation,
			collapseBatchProject: filtering ? collapseInFilter : collapseBatchProject,
			collapseProject: filtering ? collapseInFilter : collapseProject,
			removeProject: removePanelProject,
			deleteSession: deletePanelSession,
			defaultNewSession,
			defaultSelectSession,
			expandBatchProject: filtering ? expandInFilter : expandBatchProject,
			expandProject: filtering ? expandInFilter : expandProject,
			isProjectActive,
			loadSessions: (cwd) => {
				void loadSessions(cwd);
			},
			navigateProject,
			openClawSettings: () => {
				void navigate({ to: "/settings/$tab", params: { tab: "im" } });
			},
			renameSession: renamePanelSession,
			selectBatchSession,
			selectSession: selectSidebarSession,
		},
	};
}
