import type {
	DefaultConversationFilter,
	Project,
	SessionExecutionMode,
	SessionInfo,
	SidebarSessionGrouping,
} from "@shared/store/atoms";
import type { SidebarSectionId } from "@shared/store/sidebar-sections";
import type { SidebarConversationInfo } from "../../../../services/sidebar-conversation-projection";
import type { SidebarConversationOrigin } from "../../../../services/sidebar-flat-conversations";

export interface ProjectsPanelProps {
	defaultSessionListClassName?: string;
	projectsToolbarClassName?: string;
	onOpenSession: (cwd: string, sessionPath?: string, executionMode?: SessionExecutionMode) => Promise<void>;
}

export interface BatchProjectEntry {
	project: Project;
	sessions: SidebarConversationInfo[];
}

export interface ArchivedSidebarSessionEntry {
	archivedAt: number;
	allowMutations: boolean;
	cwd: string;
	projectLabel?: string;
	session: SidebarConversationInfo;
}

export interface ProjectsPanelModel {
	activeSessionPath: string;
	archivedSessions: ArchivedSidebarSessionEntry[];
	batchProjects: BatchProjectEntry[];
	defaultConversationFilter: DefaultConversationFilter;
	defaultProject: Project | undefined;
	/** 按状态分组时，默认区列表里混入的项目会话及其所属项目；按项目分组时为空。 */
	defaultProjectOrigins: ReadonlyMap<string, SidebarConversationOrigin> | undefined;
	defaultSessions: SidebarConversationInfo[];
	/**
	 * Claw 分段对应的伪项目，cwd 是 im-gateway 自己的目录（ADR-0005），与「对话」是两个物理目录：
	 * 选中 / 查 access 必须用它，否则会错误地走交互式恢复而进不了只读视图。分段不显示时为空。
	 */
	clawProject: Project | undefined;
	clawSessions: SidebarConversationInfo[];
	/** 各分段按用户排好的顺序；按状态分组时「对话」是合并后的列表，恒在最前。已去掉隐藏的和当前工作空间没有的。 */
	visibleSections: readonly SidebarSectionId[];
	/** 正按标签筛选：只显示有匹配会话的项目与分段。 */
	filteringByTag: boolean;
	/** 「对话」里符合当前筛选的会话数；没有筛选时是全部。 */
	defaultMatchCount: number;
	isProjectExpanded: (cwd: string) => boolean;
	/** 列表里要显示的项目及其会话，已按「过滤」和标签筛选；`userProjects` / `projectSessions` 始终是全量。 */
	projectGroups: BatchProjectEntry[];
	batchGroups: BatchProjectEntry[];
	userProjects: Project[];
	projectSessions: (cwd: string) => SidebarConversationInfo[];
	projectSessionsLoading: (cwd: string) => boolean;
	projectsLoading: boolean;
	defaultSessionsLoading: boolean;
	sessionGrouping: SidebarSessionGrouping;
	actions: {
		archiveProject(cwd: string): void;
		batchNewSession(cwd: string): void;
		clearClaw(): void;
		clearConversation(cwd: string): void;
		collapseBatchProject(cwd: string): void;
		collapseProject(cwd: string): void;
		deleteSession(session: SessionInfo): void;
		defaultNewSession(cwd: string): void;
		defaultSelectSession(cwd: string, session: SidebarConversationInfo): void;
		expandBatchProject(cwd: string): void;
		expandProject(cwd: string): void;
		isProjectActive(cwd: string): boolean;
		/** 拉取某个项目的会话；项目没展开时列表默认是空的，需要主动加载。 */
		loadSessions(cwd: string): void;
		navigateProject(cwd: string): void;
		openClawSettings(): void;
		removeProject(cwd: string): void;
		renameSession(cwd: string, sessionPath: string, name: string): void;
		selectBatchSession(cwd: string, session: SidebarConversationInfo): void;
		selectSession(cwd: string, session: SidebarConversationInfo): void;
	};
}
