import type { PinnedSessionPaths, SessionInfo } from "@shared/store/atoms";
import { orderSidebarSessions, type SidebarSessionOrder, type SidebarSessionOrdering } from "./sidebar-session-order";

/** 按状态分组时的三段，像收件箱一样从「正在发生」到「可以不管」。 */
export type SidebarStatusSection = "active" | "unread" | "idle";

const SECTION_ORDER: readonly SidebarStatusSection[] = ["active", "unread", "idle"];

export interface SidebarSessionStatusSources {
	/** 自己的回合在跑，或工蜂在干活。 */
	busyPaths: ReadonlySet<string>;
	/** 停下来等用户处理；任务还没结束，仍算进行中。 */
	waitingPaths: { has(path: string): boolean };
	/** 跑完还没打开看的会话；打开后主进程随即移出，该会话归入空闲。 */
	attentionPaths: ReadonlySet<string>;
}

/** `paths` 通常只有一条；自动化会话组传入全部运行，任一条在忙或未读即代表整组。 */
export function resolveStatusSection(
	paths: readonly string[],
	{ busyPaths, waitingPaths, attentionPaths }: SidebarSessionStatusSources,
): SidebarStatusSection {
	if (paths.some((path) => busyPaths.has(path) || waitingPaths.has(path))) return "active";
	if (paths.some((path) => attentionPaths.has(path))) return "unread";
	return "idle";
}

/**
 * 先按状态分段，段内沿用侧栏统一的排序（置顶在前）。「进行中」「未读」始终全部露出，
 * 默认条数的限制只作用于「空闲」，否则要紧的会话会被折叠掉。
 */
export function buildStatusSessionOrdering<T extends SessionInfo>(
	sessions: readonly T[],
	pinnedPaths: PinnedSessionPaths,
	defaultVisibleIdleCount: number,
	showAll: boolean,
	order: SidebarSessionOrder,
	sectionOf: (session: T) => SidebarStatusSection,
): SidebarSessionOrdering<T> {
	const buckets: Record<SidebarStatusSection, T[]> = { active: [], unread: [], idle: [] };
	for (const session of orderSidebarSessions(sessions, pinnedPaths, order)) buckets[sectionOf(session)].push(session);
	const all = SECTION_ORDER.flatMap((section) => buckets[section]);
	const pinnedIdleCount = buckets.idle.filter((session) => pinnedPaths.has(session.path)).length;
	const collapsedCount =
		buckets.active.length + buckets.unread.length + Math.max(defaultVisibleIdleCount, pinnedIdleCount);
	const visible = showAll ? all : all.slice(0, collapsedCount);
	return {
		all,
		hasMore: all.length > collapsedCount,
		hiddenCount: Math.max(0, all.length - visible.length),
		visible,
	};
}
