import type { SidebarSessionListScope } from "@shared/store/atoms";
import {
	automationSessionLinksAtom,
	busySessionPathsAtom,
	conversationFilterTagId,
	conversationTagsAtom,
	pinnedSessionPathsAtom,
	renamingSessionPathAtom,
	scheduledSessionPathsAtom,
	sessionContextMenuAtom,
	sessionDisplayLabel,
	sidebarSessionViewAtom,
} from "@shared/store/atoms";
import { attentionSessionPathsAtom } from "@shared/store/attention-sessions-atoms";
import { pendingInteractionPathsAtom } from "@shared/store/pending-interactions-atoms";
import { isSshProjectUri } from "@vetta/ssh-transport/project-uri";
import { useAtom, useAtomValue, useSetAtom } from "jotai";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { conversationTagIds } from "../../../../shared/conversation-tags";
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
import type { SidebarConversationOrigin } from "../services/sidebar-flat-conversations";
import { buildSidebarSessionOrdering } from "../services/sidebar-session-order";
import {
	buildStatusSessionOrdering,
	resolveStatusSection,
	type SidebarStatusSection,
} from "../services/sidebar-status-sections";
import { reuseUnchangedSessionViews } from "./stableSessionViews";
import { useSidebarSessionOrder } from "./useSidebarSessionOrder";

const DEFAULT_VISIBLE_DEFAULT_SESSIONS = 5;

const STATUS_SECTION_LABEL_KEYS = {
	waiting: "sidebar.view.statusWaiting",
	active: "sidebar.view.statusActive",
	unread: "sidebar.view.statusUnread",
	idle: "sidebar.view.statusIdle",
} as const satisfies Record<SidebarStatusSection, string>;

/** 按状态分组时的一段；没有会话的段不出现。 */
export interface SessionStatusSection {
	id: SidebarStatusSection;
	label: string;
	/** 折叠后的行数：自动化会话组计一行。 */
	count: number;
	sessions: DefaultSessionListItemView[];
	visibleSessions: DefaultSessionListItemView[];
}

export interface DefaultSessionListItemView extends AutomationGroupRowFields {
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
	titleExtra?: string;
	tagColors?: readonly string[];
	/** 平铺展示时项目会话所属的项目名；默认「对话」区的会话为空。 */
	projectLabel?: string;
	/** 所属项目在 SSH 远程主机上。 */
	projectRemote?: boolean;
	session: SidebarConversationInfo;
}

interface UseDefaultSessionListModelArgs {
	activeSessionPath: string;
	cwd: string;
	filter: SidebarSessionListScope;
	onNewSession?: () => void;
	onRenameSession: (cwd: string, sessionPath: string, name: string) => void;
	onSelectSession: (cwd: string, session: SidebarConversationInfo) => void;
	/** 平铺展示时混入的项目会话，按 `sidebarConversationKey` 记录其所属项目；缺省表示全部来自 `cwd`。 */
	projectOrigins?: ReadonlyMap<string, SidebarConversationOrigin>;
	sessions: SidebarConversationInfo[];
}

const NO_PROJECT_ORIGINS: ReadonlyMap<string, SidebarConversationOrigin> = new Map();

export function useDefaultSessionListModel({
	activeSessionPath,
	cwd,
	filter,
	onNewSession,
	onRenameSession,
	onSelectSession,
	projectOrigins = NO_PROJECT_ORIGINS,
	sessions,
}: UseDefaultSessionListModelArgs) {
	const { t } = useTranslation("project");
	const setContextMenu = useSetAtom(sessionContextMenuAtom);
	const viewCacheRef = useRef(new Map<string, DefaultSessionListItemView>());
	const [renamingSessionPath, setRenamingSessionPath] = useAtom(renamingSessionPathAtom);
	const runningSessionPaths = useAtomValue(busySessionPathsAtom);
	const pendingInteractionPaths = useAtomValue(pendingInteractionPathsAtom);
	const pinnedSessionPaths = useAtomValue(pinnedSessionPathsAtom);
	const scheduledSessionPaths = useAtomValue(scheduledSessionPathsAtom);
	const scheduledBasenames = useMemo(() => {
		const basenames = new Set<string>();
		for (const path of scheduledSessionPaths) basenames.add(path.slice(path.lastIndexOf("/") + 1));
		return basenames;
	}, [scheduledSessionPaths]);
	const [showAll, setShowAll] = useState(false);
	const tags = useAtomValue(conversationTagsAtom);
	const tagFilterId = conversationFilterTagId(filter);
	// 标签档只收窄可见集合，不改变来源与排序；「对话」档仍包含已打标的会话。
	const taggedSessions = useMemo(
		() =>
			tagFilterId === null
				? sessions
				: sessions.filter((session) => conversationTagIds(tags, session.path).includes(tagFilterId)),
		[sessions, tagFilterId, tags],
	);
	const tagColorById = useMemo(() => new Map(tags.tags.map((tag) => [tag.id, tag.color])), [tags.tags]);
	// 同一自动化「每次新建会话」产生的会话折叠成一行，排序与「显示更多」都按折叠后的行数算。
	const automationLinks = useAtomValue(automationSessionLinksAtom);
	const collapsed = useMemo(
		() => collapseAutomationSessions(taggedSessions, automationLinks, pinnedSessionPaths),
		[automationLinks, pinnedSessionPaths, taggedSessions],
	);
	const [expandedTaskIds, setExpandedTaskIds] = useState<ReadonlySet<string>>(() => new Set<string>());
	const sessionOrder = useSidebarSessionOrder();
	const isClaw = filter === "claw";
	// Claw 是自带标题的独立分段，里面不再套一层状态分段。
	const groupByStatus = useAtomValue(sidebarSessionViewAtom).grouping === "status" && !isClaw;
	const attentionPaths = useAtomValue(attentionSessionPathsAtom);
	/** 不按状态分组时为 null。 */
	const sectionOf = useMemo(() => {
		if (!groupByStatus) return null;
		const sources = {
			busyPaths: runningSessionPaths,
			waitingPaths: pendingInteractionPaths,
			attentionPaths,
		};
		return (session: SidebarConversationInfo): SidebarStatusSection => {
			const group = collapsed.groupsByHeadPath.get(session.path);
			return resolveStatusSection(group ? group.members.map(({ path }) => path) : [session.path], sources);
		};
	}, [attentionPaths, collapsed.groupsByHeadPath, groupByStatus, pendingInteractionPaths, runningSessionPaths]);
	const buildOrdering = useCallback(
		(expanded: boolean) =>
			sectionOf
				? buildStatusSessionOrdering(
						collapsed.sessions,
						pinnedSessionPaths,
						DEFAULT_VISIBLE_DEFAULT_SESSIONS,
						expanded,
						sessionOrder,
						sectionOf,
					)
				: buildSidebarSessionOrdering(
						collapsed.sessions,
						pinnedSessionPaths,
						DEFAULT_VISIBLE_DEFAULT_SESSIONS,
						expanded,
						sessionOrder,
					),
		[collapsed.sessions, pinnedSessionPaths, sectionOf, sessionOrder],
	);
	const ordering = useMemo(() => buildOrdering(showAll), [buildOrdering, showAll]);
	const revealedActiveSessionRef = useRef<string | null>(null);
	const [prevFilter, setPrevFilter] = useState(filter);
	if (prevFilter !== filter) {
		setPrevFilter(filter);
		setShowAll(false);
	}

	const activeConversationKey = activeSessionPath ? `conversation:${activeSessionPath}` : "";
	const activeSession = sectionOf
		? ordering.all.find((session) =>
				(collapsed.groupsByHeadPath.get(session.path)?.members ?? [session]).some(
					({ path }) => path === activeSessionPath,
				),
			)
		: undefined;
	const activeSection = sectionOf && activeSession ? sectionOf(activeSession) : "";
	// 换了排序方式或换了状态分段，正在看的会话位置随之改变，需要按新顺序再判断一次是否要展开；
	// 位置依据不变的普通刷新（其他会话的运行状态变化等）不再重复展开，尊重用户手动收起。
	const revealDecisionKey = activeConversationKey
		? `${sessionOrder.sort}|${activeSection}|${activeConversationKey}`
		: "";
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
		if (activeIndex >= buildOrdering(false).visible.length) setShowAll(true);
	}, [activeConversationKey, revealDecisionKey, activeSessionPath, buildOrdering, collapsed, ordering.all]);

	const { allViews, visibleKeys } = useMemo(() => {
		const toView = (session: SidebarConversationInfo): DefaultSessionListItemView => {
			const identity = sidebarConversationIdentity(session, {
				conversationLabel: sessionDisplayLabel(session),
			});
			const isActive = isSidebarConversationActive(session, activeSessionPath);
			const origin = projectOrigins.get(identity.key);
			const isRenaming = renamingSessionPath === session.path;
			const isRunning = runningSessionPaths.has(session.path);
			const isWaiting = pendingInteractionPaths.has(session.path);
			const isSchedule =
				scheduledSessionPaths.has(session.path) ||
				scheduledBasenames.has(session.path.slice(session.path.lastIndexOf("/") + 1));
			return {
				key: identity.key,
				path: session.path,
				label: identity.label,
				active: isActive,
				pinned: pinnedSessionPaths.has(session.path),
				renaming: isRenaming,
				running: isRunning,
				waiting: isWaiting,
				scheduled: isSchedule,
				// 标签档下所有行都属于同一个标签，再画一遍色点只是噪音。
				tagColors: tagFilterId === null ? sessionTagColors(tags, tagColorById, session.path) : undefined,
				projectLabel: origin?.projectLabel,
				projectRemote: origin !== undefined && isSshProjectUri(origin.cwd),
				session,
			};
		};
		const viewsByPath = new Map<string, DefaultSessionListItemView>();
		const cachedToView = (session: SidebarConversationInfo): DefaultSessionListItemView => {
			const cached = viewsByPath.get(session.path);
			if (cached) return cached;
			const view = toView(session);
			viewsByPath.set(session.path, view);
			return view;
		};
		const rows = expandAutomationGroupRows(
			ordering.all.map(cachedToView),
			collapsed.groupsByHeadPath,
			expandedTaskIds,
			cachedToView,
		);
		const visibleRows = expandAutomationGroupRows(
			ordering.visible.map(cachedToView),
			collapsed.groupsByHeadPath,
			expandedTaskIds,
			cachedToView,
		);
		return {
			// 未变的行还回旧引用，让下游行组件的 memo 生效。
			allViews: reuseUnchangedSessionViews(viewCacheRef.current, rows),
			visibleKeys: new Set(visibleRows.map((row) => row.key)),
		};
	}, [
		activeSessionPath,
		collapsed.groupsByHeadPath,
		expandedTaskIds,
		ordering.visible,
		renamingSessionPath,
		runningSessionPaths,
		pendingInteractionPaths,
		pinnedSessionPaths,
		scheduledBasenames,
		scheduledSessionPaths,
		ordering.all,
		projectOrigins,
		tagColorById,
		tagFilterId,
		tags,
	]);

	const visibleViews = allViews.filter(({ key }) => visibleKeys.has(key));
	/** 不按状态分组时为 null，由调用方按单个列表渲染。 */
	const statusSections = useMemo<SessionStatusSection[] | null>(() => {
		if (!sectionOf) return null;
		const sections = new Map<SidebarStatusSection, SessionStatusSection>();
		// 组员行（nested）只跟在组头后面、归入组头所在的段；其余各行与 ordering.all 一一对应。
		let rowIndex = -1;
		for (const view of allViews) {
			if (!view.nested) rowIndex += 1;
			const session = ordering.all[rowIndex];
			if (!session) continue;
			const id = sectionOf(session);
			const section = sections.get(id) ?? {
				id,
				label: t(STATUS_SECTION_LABEL_KEYS[id]),
				count: 0,
				sessions: [],
				visibleSessions: [],
			};
			sections.set(id, section);
			if (!view.nested) section.count += 1;
			section.sessions.push(view);
			if (visibleKeys.has(view.key)) section.visibleSessions.push(view);
		}
		// 一个会话都没有时仍留出「空闲」标题，更多菜单才有地方放。
		if (sections.size === 0) {
			return [{ id: "idle", label: t(STATUS_SECTION_LABEL_KEYS.idle), count: 0, sessions: [], visibleSessions: [] }];
		}
		return [...sections.values()];
	}, [allViews, ordering.all, sectionOf, t, visibleKeys]);

	// 项目会话的选中、重命名要用项目自己的 cwd 查 access，不能用默认区的 cwd。
	const sessionCwd = useCallback(
		(session: SidebarConversationInfo) => projectOrigins.get(sidebarConversationKey(session))?.cwd ?? cwd,
		[cwd, projectOrigins],
	);
	// per-row 回调必须引用稳定，否则行组件的 memo 永远命中不了。
	const openContextMenu = useCallback(
		(event: React.MouseEvent, session: SidebarConversationInfo) => {
			setContextMenu({
				x: event.clientX,
				y: event.clientY,
				session,
				allowMutations: !isClaw,
				canTag: !isClaw,
				// 项目会话跟随项目归属工作空间，不能单独移动。
				independent: !isClaw && !projectOrigins.has(sidebarConversationKey(session)),
			});
		},
		[isClaw, projectOrigins, setContextMenu],
	);
	const rename = useCallback(
		(session: SidebarConversationInfo, name: string) => {
			onRenameSession(sessionCwd(session), session.path, name);
		},
		[onRenameSession, sessionCwd],
	);
	const renameDone = useCallback(() => setRenamingSessionPath(null), [setRenamingSessionPath]);
	const select = useCallback(
		(session: SidebarConversationInfo) => onSelectSession(sessionCwd(session), session),
		[onSelectSession, sessionCwd],
	);
	const toggleShowAll = useCallback(() => setShowAll((value) => !value), []);
	const collapseToDefault = useCallback(() => setShowAll(false), []);
	const toggleGroup = useCallback((taskId: string) => {
		setExpandedTaskIds((prev) => {
			const next = new Set(prev);
			if (!next.delete(taskId)) next.add(taskId);
			return next;
		});
	}, []);

	const emptyLabels = tagFilterId
		? {
				emptyTitle: t("sidebar.defaultConversation.emptyTagTitle"),
				emptyDescription: t("sidebar.defaultConversation.emptyTagDescription"),
				emptyAction: t("sidebar.defaultConversation.emptyAction"),
			}
		: isClaw
			? {
					emptyTitle: t("sidebar.defaultConversation.emptyClawTitle"),
					emptyDescription: t("sidebar.defaultConversation.emptyClawDescription"),
				}
			: {
					emptyTitle: t("sidebar.defaultConversation.emptyTitle"),
					emptyDescription: t("sidebar.defaultConversation.emptyDescription"),
					emptyAction: t("sidebar.defaultConversation.emptyAction"),
				};

	return {
		contextMenuEnabled: true,
		hasMore: ordering.hasMore,
		labels: {
			collapse: t("sidebar.projects.collapseSessions"),
			more: t("actions.more"),
			noProject: t("sidebar.view.noProject"),
			expand: t("sidebar.projects.expandMore", { count: ordering.hiddenCount }),
			...emptyLabels,
		},
		sessions: allViews,
		showAll,
		statusSections,
		totalCount: ordering.all.length,
		visibleSessions: visibleViews,
		actions: {
			// 标签档下也给「开始新对话」：新建的会话会继承当前标签，不会开完就看不见。
			emptyAction: !isClaw && onNewSession ? onNewSession : undefined,
			collapseToDefault,
			openContextMenu,
			rename,
			renameDone,
			select,
			toggleGroup,
			toggleShowAll,
		},
	};
}
