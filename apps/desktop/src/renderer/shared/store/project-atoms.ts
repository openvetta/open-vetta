import { i18n } from "@shared/i18n";
import { isSubPath, pathBasename, pathJoin } from "@shared/lib/utils";
import type { RuntimeSessionAccess } from "@vetta/runtime-core";
import { atom } from "jotai";
import { atomWithStorage, createJSONStorage } from "jotai/utils";
import { SCHEDULE_SESSION_MARKER } from "../../../shared/scheduled-session";
import {
	removeSessionArchives,
	type SessionArchives,
	sessionArchivesFromSnapshot,
	setSessionArchived,
} from "../../../shared/session-archives";
import {
	parseSessionPins,
	removeSessionPins,
	type SessionPins,
	sessionPinsFromSnapshot,
	setSessionPinned,
} from "../../../shared/session-pins";
import { NESTED_WORKTREES_DIR } from "../../../shared/worktrees-ipc";

export type ProjectType = "normal" | "batch";

export interface Project {
	cwd: string;
	name?: string;
	sessionCount: number;
	type: ProjectType;
	/** 是否为默认「对话」项目（运行时虚拟注入，不写入 config.projects）。 */
	isDefault?: boolean;
}

/**
 * 默认「对话」项目写入列表（含 localStorage 缓存）时用的名字。它是语言无关的占位：
 * 界面上看到的名字一律走 projectDisplayName / getProjectDisplayName，随应用语言翻译，
 * 否则英文界面会残留这个中文名。
 */
export const DEFAULT_CONVERSATION_PROJECT_NAME = "对话";

/** 默认「对话」项目在当前应用语言下的显示名（与侧栏标签页共用同一条译文）。 */
function defaultConversationDisplayName(): string {
	return i18n.t("project:filterTabs.conversation");
}

/** 项目的展示名：默认「对话」项目随语言翻译，其余项目用自己的名字，缺省退回目录名。 */
export function projectDisplayName(project: Pick<Project, "cwd" | "name" | "isDefault">): string {
	if (project.isDefault) return defaultConversationDisplayName();
	return project.name ?? pathBasename(project.cwd);
}
export const DEFAULT_CONVERSATION_CWD_STORAGE_KEY = "vetta-default-conversation-cwd";

function readCachedDefaultConversationCwd(): string {
	try {
		return localStorage.getItem(DEFAULT_CONVERSATION_CWD_STORAGE_KEY) ?? "";
	} catch {
		return "";
	}
}

export function persistDefaultConversationCwd(cwd: string): void {
	try {
		if (cwd) localStorage.setItem(DEFAULT_CONVERSATION_CWD_STORAGE_KEY, cwd);
		else localStorage.removeItem(DEFAULT_CONVERSATION_CWD_STORAGE_KEY);
	} catch {
		// 隐私模式或配额不足时保留当前内存态；缓存仅用于加速冷启动首帧恢复。
	}
}

/**
 * 默认「对话」项目的 cwd（绝对路径）。
 * 首帧优先从 localStorage 恢复上次路径以避免阻塞路由恢复，随后由主进程 ConfigGet 校正并写回。
 */
export const defaultConversationCwdAtom = atom<string>(readCachedDefaultConversationCwd());

/**
 * im-gateway 的 cwd（绝对路径），与桌面「对话」cwd 物理分离（ADR-0005）。
 * 用于判定一条 session 是否是 Claw（IM）来源：session.cwd === defaultImConversationCwdAtom。
 */
export const defaultImConversationCwdAtom = atom<string>("");

/**
 * 知识库加工特殊项目 cwd（~/.vetta/knowledges/processing_records）。
 * 用于判定一条 session 是否是知识库加工 session：session.path 落在该 cwd 的 sessions 目录下。
 */
export const knowledgeProcessingCwdAtom = atom<string>("");

/**
 * 根据 cwd 获取项目展示名：默认「对话」项目返回随语言翻译的名字，其它项目使用 cwd basename。
 * 传入 defaultCwd 来识别默认项目（避免对 atom 的隐式依赖，便于在非 React 环境调用）。
 */
export function getProjectDisplayName(cwd: string, defaultCwd: string): string {
	if (defaultCwd && cwd === defaultCwd) return defaultConversationDisplayName();
	return pathBasename(cwd);
}

/** worktree 会话（ADR-0172）的运行目录 → 它列在其下的项目目录。 */
const worktreeSessionProjects = new Map<string, string>();

/**
 * 会话运行在 worktree 里，不在项目目录本身：worktree 在项目目录之外，或在项目的
 * `.vetta/worktrees/` 下（Vetta 把 worktree 建在仓库里）。「对话」项目的会话子目录不算。
 */
export function isWorktreeRunCwd(runCwd: string, projectCwd: string): boolean {
	if (!runCwd || !projectCwd || runCwd === projectCwd) return false;
	return !isSubPath(runCwd, projectCwd) || isSubPath(runCwd, pathJoin(projectCwd, NESTED_WORKTREES_DIR));
}

/**
 * 记下一个会话运行在 worktree 里，侧边栏仍把它归到 `projectCwd`。
 * 新建 worktree 会话、以及列出项目会话时看到运行目录是 worktree 的，都要记。
 */
export function rememberWorktreeSessionProject(runCwd: string, projectCwd: string): void {
	if (isWorktreeRunCwd(runCwd, projectCwd)) {
		worktreeSessionProjects.set(runCwd, projectCwd);
	}
}

/**
 * ADR-0007：默认「对话」session 的运行 cwd 是项目根（`defaultCwd`）下的 per-session 子目录，
 * 但侧边栏 sessionsMap / 默认会话列表都以项目根为 bucket key。任何要落到侧边栏 bucket 的
 * 操作（ensureLocalSession / applyLocalRename / loadSessions / 顶部新会话目标 cwd）都必须先把
 * 子目录 cwd 归一回项目根，否则会出现「乐观行进错桶、改名落空、列表要刷新才更新」等问题。
 * worktree 会话（ADR-0172）同理，运行目录在 worktree 里，bucket 是它所属的项目。
 * 其余项目的 cwd 原样返回。
 */
export function conversationBucketCwd(cwd: string, defaultCwd: string): string {
	const worktreeProject = worktreeSessionProjects.get(cwd);
	if (worktreeProject) return worktreeProject;
	if (defaultCwd && cwd !== defaultCwd && isSubPath(cwd, defaultCwd)) return defaultCwd;
	return cwd;
}

export interface SessionInfo {
	id: string;
	path: string;
	cwd: string;
	name?: string;
	firstMessage: string;
	modifiedAt: number;
	/** 会话创建时间；乐观插入的本地条目与无法解析头部的历史会话缺省。 */
	createdAt?: number;
	/** 宿主显式声明的访问能力；乐观创建的本地条目可能暂未解析。 */
	access?: RuntimeSessionAccess;
	/** Parent session jsonl path when this session was forked. */
	parentSessionPath?: string;
	/** User entry id in the parent session this fork was created from. */
	parentEntryId?: string;
}

/** Team session fields retained by the shared context-menu state. */
export interface AgentTeamSessionInfo extends SessionInfo {
	kind: "agent-team";
	teamId: string;
	teamSessionId: string;
	sessionTitle: string;
	memberAvatarUrls: readonly string[];
}

export type SessionContextMenuSession = SessionInfo | AgentTeamSessionInfo;

/** coding-agent 对「无消息」session 给出的占位 firstMessage，UI 层不直接展示。 */
export const NO_MESSAGES_SENTINEL = "(no messages)";
/** 既无用户命名、也无首条消息时的展示名。 */
export const UNNAMED_SESSION_LABEL = "未命名会话";

/**
 * 会话在侧边栏 / 标题栏的展示名：优先用户命名，其次首条消息文本；
 * 两者皆空（或仅为 coding-agent 占位串）时回退到「未命名会话」。
 */
export function sessionDisplayLabel(session: Pick<SessionInfo, "name" | "firstMessage">): string {
	// 兼容旧定时 session：剥离历史遗留的不可见标记前缀（见 scheduled-session）。
	const raw = (session.name || session.firstMessage || "").split(SCHEDULE_SESSION_MARKER).join("").trim();
	if (!raw || raw === NO_MESSAGES_SENTINEL) return UNNAMED_SESSION_LABEL;
	return raw;
}

export const PROJECTS_CACHE_STORAGE_KEY = "vetta-projects-cache-v1";
const PROJECTS_CACHE_SCHEMA_VERSION = 1;

interface StoredProjectsCache {
	schemaVersion: typeof PROJECTS_CACHE_SCHEMA_VERSION;
	projects: Project[];
}

export function parseCachedProjects(value: unknown): Project[] | null {
	if (typeof value !== "object" || value === null || Array.isArray(value)) return null;
	const input = value as { schemaVersion?: unknown; projects?: unknown };
	if (input.schemaVersion !== PROJECTS_CACHE_SCHEMA_VERSION || !Array.isArray(input.projects)) return null;
	const projects: Project[] = [];
	for (const entry of input.projects) {
		if (typeof entry !== "object" || entry === null || Array.isArray(entry)) return null;
		const item = entry as { cwd?: unknown; name?: unknown; type?: unknown; isDefault?: unknown };
		if (typeof item.cwd !== "string" || item.cwd.length === 0) return null;
		const type: ProjectType = item.type === "batch" ? "batch" : "normal";
		projects.push({
			cwd: item.cwd,
			...(typeof item.name === "string" ? { name: item.name } : {}),
			sessionCount: 0,
			type,
			...(item.isDefault === true ? { isDefault: true } : {}),
		});
	}
	return projects;
}

export function readCachedProjects(): Project[] | null {
	try {
		const raw = localStorage.getItem(PROJECTS_CACHE_STORAGE_KEY);
		if (!raw) return null;
		return parseCachedProjects(JSON.parse(raw) as unknown);
	} catch {
		return null;
	}
}

export function persistCachedProjects(projects: readonly Project[]): void {
	const payload: StoredProjectsCache = {
		schemaVersion: PROJECTS_CACHE_SCHEMA_VERSION,
		projects: projects.map((project) => ({
			cwd: project.cwd,
			...(project.name !== undefined ? { name: project.name } : {}),
			sessionCount: 0,
			type: project.type,
			...(project.isDefault ? { isDefault: true } : {}),
		})),
	};
	try {
		localStorage.setItem(PROJECTS_CACHE_STORAGE_KEY, JSON.stringify(payload));
	} catch {
		// 隐私模式或配额不足时保留当前内存态；缓存仅用于冷启动侧栏去闪烁。
	}
}

const initialCachedProjects = readCachedProjects();
export const projectsAtom = atom<Project[]>(initialCachedProjects ?? []);
export const projectsInitializedAtom = atom<boolean>(initialCachedProjects !== null);
export const expandedProjectsAtom = atom<Set<string>>(new Set<string>());
export const sessionsMapAtom = atom<Map<string, SessionInfo[]>>(new Map<string, SessionInfo[]>());
export const sessionLoadingCwdsAtom = atom<Set<string>>(new Set<string>());

export type PinnedSessionPaths = SessionPins;

/**
 * 会话置顶是主进程 `session-pins.json` 的镜像（配对的手机也读写同一份），由
 * useSessionPinsSync 首屏拉取并跟随广播刷新。本地改动先乐观生效，再以主进程
 * 返回的快照为准。
 */
export const pinnedSessionPathsAtom = atom<Map<string, number>>(new Map());
export const setSessionPinnedAtom = atom(null, (get, set, input: { path: string; pinned: boolean }) => {
	set(pinnedSessionPathsAtom, setSessionPinned(get(pinnedSessionPathsAtom), input));
	void window.vetta.sessionPins
		.set(input)
		.then((snapshot) => set(pinnedSessionPathsAtom, sessionPinsFromSnapshot(snapshot)))
		.catch(() => {
			// 主进程写入失败时保留乐观值；下一次广播会把它校正回来。
		});
});
export const removePinnedSessionsAtom = atom(null, (get, set, paths: Iterable<string>) => {
	const list = [...paths];
	const current = get(pinnedSessionPathsAtom);
	const next = removeSessionPins(current, list);
	if (next === current) return;
	set(pinnedSessionPathsAtom, new Map(next));
	void window.vetta.sessionPins
		.forget(list)
		.then((snapshot) => set(pinnedSessionPathsAtom, sessionPinsFromSnapshot(snapshot)))
		.catch(() => {
			// 同上：失败时保留乐观值。
		});
});

export type ArchivedSessionPaths = SessionArchives;

/**
 * 会话归档是主进程 `session-archives.json` 的镜像（配对的手机也读取同一份），由
 * useSessionArchivesSync 首屏拉取并跟随广播刷新。本地改动先乐观生效，再以主进程
 * 返回的快照为准。归档时同时乐观取消置顶，与主进程保持一致。
 */
export const archivedSessionPathsAtom = atom<Map<string, number>>(new Map());
export const setSessionArchivedAtom = atom(null, (get, set, input: { path: string; archived: boolean }) => {
	set(archivedSessionPathsAtom, setSessionArchived(get(archivedSessionPathsAtom), input));
	if (input.archived) {
		const currentPins = get(pinnedSessionPathsAtom);
		if (currentPins.has(input.path)) {
			set(pinnedSessionPathsAtom, setSessionPinned(currentPins, { path: input.path, pinned: false }));
		}
	}
	void window.vetta?.sessionArchives
		?.set(input)
		.then((snapshot) => set(archivedSessionPathsAtom, sessionArchivesFromSnapshot(snapshot)))
		.catch(() => {
			// 主进程写入失败时保留乐观值；下一次广播会把它校正回来。
		});
});
export const removeArchivedSessionsAtom = atom(null, (get, set, paths: Iterable<string>) => {
	const list = [...paths];
	const current = get(archivedSessionPathsAtom);
	const next = removeSessionArchives(current, list);
	if (next === current) return;
	set(archivedSessionPathsAtom, new Map(next));
	void window.vetta?.sessionArchives
		?.forget(list)
		.then((snapshot) => set(archivedSessionPathsAtom, sessionArchivesFromSnapshot(snapshot)))
		.catch(() => {
			// 同上：失败时保留乐观值。
		});
});

/** 侧栏「已归档」区段展开状态：每次启动默认收起，避免占空间。 */
export const sidebarArchivedOpenAtom = atom<boolean>(false);

/** 旧版本把置顶存在 localStorage；首次同步时交给主进程，之后删掉。 */
const LEGACY_SIDEBAR_SESSION_PINS_STORAGE_KEY = "vetta-sidebar-session-pins";

export function takeLegacySidebarSessionPins(): SessionPins {
	try {
		const raw = localStorage.getItem(LEGACY_SIDEBAR_SESSION_PINS_STORAGE_KEY);
		return raw ? parseSessionPins(JSON.parse(raw) as unknown) : new Map();
	} catch {
		return new Map();
	}
}

export function clearLegacySidebarSessionPins(): void {
	try {
		localStorage.removeItem(LEGACY_SIDEBAR_SESSION_PINS_STORAGE_KEY);
	} catch {
		// 删不掉也无妨：合并按「同一路径取较新时间」幂等，下次启动再交一次。
	}
}

export const SIDEBAR_WIDTH_STORAGE_KEY = "vetta-sidebar-width";
export const SIDEBAR_WIDTH_DEFAULT = 220;
/** 与 useSidebarModel.MIN_WIDTH 保持一致 */
export const SIDEBAR_WIDTH_MIN = 180;
const readSidebarWidth = (): number => {
	const raw = localStorage.getItem(SIDEBAR_WIDTH_STORAGE_KEY);
	if (raw == null) return SIDEBAR_WIDTH_DEFAULT;
	const n = Number(raw);
	if (!Number.isFinite(n) || n <= 0) return SIDEBAR_WIDTH_DEFAULT;
	return Math.max(SIDEBAR_WIDTH_MIN, n);
};
export const sidebarWidthAtom = atom<number>(readSidebarWidth());
const sidebarProjectsStorage = createJSONStorage<boolean>();

export const sidebarProjectsOpenAtom = atomWithStorage<boolean>(
	"vetta-sidebar-projects-open",
	true,
	{
		...sidebarProjectsStorage,
		getItem(key, initialValue) {
			const value: unknown = sidebarProjectsStorage.getItem(key, initialValue);
			return typeof value === "boolean" ? value : initialValue;
		},
		// The disclosure is local to this window. Restore it on mount from localStorage.
		subscribe: undefined,
	},
	{ getOnInit: true },
);

/** 会话来源维度：普通对话 / Claw。 */
export type DefaultConversationSource = "conversation" | "claw";
/**
 * 标签档与来源档是同一个下拉里的平级选项，因此编码进同一个字符串。
 * 标签只能打在普通对话上，所以选中标签时来源维度固定回落为 "conversation"。
 */
export type DefaultConversationTagFilter = `tag:${string}`;
export type DefaultConversationFilter = DefaultConversationSource | DefaultConversationTagFilter;

export function tagConversationFilter(tagId: string): DefaultConversationTagFilter {
	return `tag:${tagId}`;
}

export function isTagConversationFilter(filter: DefaultConversationFilter): filter is DefaultConversationTagFilter {
	return filter.startsWith("tag:");
}

export function conversationFilterTagId(filter: DefaultConversationFilter): string | null {
	return isTagConversationFilter(filter) ? filter.slice("tag:".length) : null;
}

export function conversationFilterSource(filter: DefaultConversationFilter): DefaultConversationSource {
	return filter === "claw" ? "claw" : "conversation";
}

const DEFAULT_CONVERSATION_FILTER_STORAGE_KEY = "vetta-default-conversation-filter";
const DEFAULT_CONVERSATION_FILTER_SCHEMA_VERSION = 1;

interface StoredDefaultConversationFilter {
	schemaVersion: typeof DEFAULT_CONVERSATION_FILTER_SCHEMA_VERSION;
	filter: DefaultConversationFilter;
}

export function parseDefaultConversationFilter(value: unknown): DefaultConversationFilter {
	if (typeof value !== "object" || value === null || Array.isArray(value)) return "conversation";
	const input = value as { schemaVersion?: unknown; filter?: unknown };
	if (input.schemaVersion !== DEFAULT_CONVERSATION_FILTER_SCHEMA_VERSION) return "conversation";
	if (input.filter === "claw") return "claw";
	// 标签可能已被删除，这里只认形状；存在性由标签快照到位后再校验并回落。
	if (typeof input.filter === "string" && input.filter.startsWith("tag:") && input.filter.length > "tag:".length) {
		return input.filter as DefaultConversationTagFilter;
	}
	return "conversation";
}

function loadDefaultConversationFilter(): DefaultConversationFilter {
	try {
		const raw = localStorage.getItem(DEFAULT_CONVERSATION_FILTER_STORAGE_KEY);
		return raw ? parseDefaultConversationFilter(JSON.parse(raw) as unknown) : "conversation";
	} catch {
		return "conversation";
	}
}

function persistDefaultConversationFilter(filter: DefaultConversationFilter): void {
	const stored: StoredDefaultConversationFilter = {
		schemaVersion: DEFAULT_CONVERSATION_FILTER_SCHEMA_VERSION,
		filter,
	};
	try {
		localStorage.setItem(DEFAULT_CONVERSATION_FILTER_STORAGE_KEY, JSON.stringify(stored));
	} catch {
		// 隐私模式或配额不足时保留当前内存态；筛选档位只是本机 UI 偏好。
	}
}

const defaultConversationFilterStateAtom = atom<DefaultConversationFilter>(loadDefaultConversationFilter());
export const defaultConversationFilterAtom = atom(
	(get) => get(defaultConversationFilterStateAtom),
	(_get, set, next: DefaultConversationFilter) => {
		persistDefaultConversationFilter(next);
		set(defaultConversationFilterStateAtom, next);
	},
);
/** 侧栏会话的分组方式：按项目分区，或把对话与项目会话平铺成一个列表。 */
export type SidebarSessionGrouping = "project" | "flat";
/** 侧栏会话的排序依据：最近回复时间（活跃会话靠前）或创建时间。 */
export type SidebarSessionSort = "updated" | "created";

export interface SidebarSessionView {
	grouping: SidebarSessionGrouping;
	sort: SidebarSessionSort;
}

const SIDEBAR_SESSION_VIEW_STORAGE_KEY = "vetta-sidebar-session-view";
const SIDEBAR_SESSION_VIEW_SCHEMA_VERSION = 1;
const DEFAULT_SIDEBAR_SESSION_VIEW: SidebarSessionView = { grouping: "project", sort: "updated" };

/** 逐字段回落：某一项存坏了不连累另一项已保存的选择。 */
export function parseSidebarSessionView(value: unknown): SidebarSessionView {
	if (typeof value !== "object" || value === null || Array.isArray(value)) return DEFAULT_SIDEBAR_SESSION_VIEW;
	const input = value as { schemaVersion?: unknown; grouping?: unknown; sort?: unknown };
	if (input.schemaVersion !== SIDEBAR_SESSION_VIEW_SCHEMA_VERSION) return DEFAULT_SIDEBAR_SESSION_VIEW;
	return {
		grouping: input.grouping === "flat" ? "flat" : "project",
		sort: input.sort === "created" ? "created" : "updated",
	};
}

function loadSidebarSessionView(): SidebarSessionView {
	try {
		const raw = localStorage.getItem(SIDEBAR_SESSION_VIEW_STORAGE_KEY);
		return raw ? parseSidebarSessionView(JSON.parse(raw) as unknown) : DEFAULT_SIDEBAR_SESSION_VIEW;
	} catch {
		return DEFAULT_SIDEBAR_SESSION_VIEW;
	}
}

function persistSidebarSessionView(view: SidebarSessionView): void {
	try {
		localStorage.setItem(
			SIDEBAR_SESSION_VIEW_STORAGE_KEY,
			JSON.stringify({ schemaVersion: SIDEBAR_SESSION_VIEW_SCHEMA_VERSION, ...view }),
		);
	} catch {
		// 隐私模式或配额不足时保留当前内存态；视图设置只是本机 UI 偏好。
	}
}

const sidebarSessionViewStateAtom = atom<SidebarSessionView>(loadSidebarSessionView());
/** 写入时只需给出要改的那一项。 */
export const sidebarSessionViewAtom = atom(
	(get) => get(sidebarSessionViewStateAtom),
	(get, set, patch: Partial<SidebarSessionView>) => {
		const next = { ...get(sidebarSessionViewStateAtom), ...patch };
		persistSidebarSessionView(next);
		set(sidebarSessionViewStateAtom, next);
	},
);

// Always start expanded on app launch — collapse state is per-session only.
export const sidebarCollapsedAtom = atom<boolean>(false);

const DEFAULT_WORKSPACE = "~/.vetta/workspace";
export const workspacePathAtom = atom<string>(localStorage.getItem("vetta-workspace-path") || DEFAULT_WORKSPACE);

export const sessionContextMenuAtom = atom<{
	x: number;
	y: number;
	session: SessionContextMenuSession;
	/** Read-only sources still allow pin/folder actions, but hide rename/delete. */
	allowMutations: boolean;
	independent?: boolean;
	/** 仅侧边栏下方的普通会话可打标签；项目内会话没有承载标签筛选的入口。 */
	canTag: boolean;
} | null>(null);
export const renamingSessionPathAtom = atom<string | null>(null);
export const projectContextMenuAtom = atom<{ x: number; y: number; project: Project } | null>(null);
/** 「管理会话」面板正在管理的项目；null 表示面板关闭。 */
export const manageSessionsProjectAtom = atom<Project | null>(null);
