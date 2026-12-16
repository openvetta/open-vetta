import { useProjectActions } from "@domains/project/hooks/useProjects";
import { activeSessionAtom, confirmDialogAtom, type SessionInfo, sessionsMapAtom } from "@shared/store/atoms";
import { showToast } from "@shared/store/toast-atoms";
import { useNavigate } from "@tanstack/react-router";
import type { TFunction } from "i18next";
import { useStore } from "jotai";
import { useCallback, useMemo } from "react";
import { useTranslation } from "react-i18next";
import type { SessionWorktree, WorktreeApplied } from "@/shared/worktrees-ipc";

export interface CleanupTarget {
	readonly worktreePath: string;
	/** 删完回到这个项目；worktree 里正开着的会话被删时跳到它的新会话页。 */
	readonly projectCwd: string;
}

/** worktree 上次应用到项目目录之后的状态；从没应用过时为 null。 */
export function appliedStatus(t: TFunction<"chat">, applied: WorktreeApplied | null): string | null {
	if (!applied) return null;
	if (!applied.current) return t("worktreeCleanup.changedSinceApplied");
	return applied.unresolved > 0
		? t("worktreeCleanup.appliedUnresolved", { count: applied.unresolved })
		: t("worktreeCleanup.applied");
}

/** 应用过、之后没再改、也没有留待合并的文件：删掉它不会丢任何东西。 */
export function isFullyApplied(applied: WorktreeApplied | null): boolean {
	return applied?.current === true && applied.unresolved === 0;
}

function insideWorktree(worktreePath: string, cwd: string): boolean {
	const root = worktreePath.replace(/[\\/]+$/, "");
	return cwd === root || cwd.startsWith(`${root}/`) || cwd.startsWith(`${root}\\`);
}

/** 删一个 worktree 之前要知道的：它现在的样子、在里面运行的会话、有没有正在运行的。 */
export interface RemovalPlan {
	readonly worktree: SessionWorktree;
	readonly projectCwd: string;
	readonly sessions: readonly SessionInfo[];
	readonly running: boolean;
}

/** 删掉它会丢什么；改动已全部应用时说明不会丢。 */
export function lossNote(
	t: TFunction<"chat">,
	worktree: SessionWorktree,
): { tone: "safe" | "warn"; text: string } | null {
	if (isFullyApplied(worktree.applied)) return { tone: "safe", text: t("worktreeCleanup.safe") };
	if (worktree.applied?.current && worktree.applied.unresolved > 0) {
		return { tone: "warn", text: t("worktreeCleanup.unresolved", { count: worktree.applied.unresolved }) };
	}
	return worktree.dirty ? { tone: "warn", text: t("worktreeCleanup.dirty") } : null;
}

/**
 * 删 worktree 的两步（ADR-0172），确认框与收尾舞台共用：先看清现状，再连同在里面运行的会话一起删。
 * worktree 一删，这些会话就再也打不开，所以一并删除，不留打不开的会话。只处理 Vetta 建的 worktree。
 */
export function useWorktreeRemoval(): {
	readonly inspect: (target: CleanupTarget) => Promise<RemovalPlan | null>;
	/** 删除成功返回 true；失败已经提示过。 */
	readonly remove: (plan: RemovalPlan) => Promise<boolean>;
} {
	const { t } = useTranslation("chat");
	const store = useStore();
	const navigate = useNavigate();
	const { deleteSession } = useProjectActions();

	const inspect = useCallback(
		async ({ worktreePath, projectCwd }: CleanupTarget): Promise<RemovalPlan | null> => {
			const worktree = await window.vetta.worktrees.describeSession(worktreePath).catch(() => null);
			if (!worktree?.managed) return null;
			const sessions = [
				...new Map(
					[...store.get(sessionsMapAtom).values()]
						.flat()
						.filter((session) => insideWorktree(worktree.worktreePath, session.cwd))
						.map((session) => [session.path, session]),
				).values(),
			];
			const running = new Set(await window.vetta.session.listRunning().catch(() => [] as string[]));
			return { worktree, projectCwd, sessions, running: sessions.some((session) => running.has(session.path)) };
		},
		[store],
	);

	const remove = useCallback(
		async ({ worktree, projectCwd, sessions }: RemovalPlan): Promise<boolean> => {
			let branchDeleted: boolean;
			try {
				({ branchDeleted } = await window.vetta.worktrees.remove(worktree.worktreePath, { force: true }));
			} catch (error) {
				showToast({
					variant: "error",
					title: t("worktreeCleanup.failed"),
					message: error instanceof Error ? error.message : String(error),
				});
				return false;
			}
			const paths = sessions.map((session) => session.path);
			const activePath = store.get(activeSessionAtom)?.sessionPath;
			if (activePath && paths.includes(activePath)) {
				// 先落到项目的新会话页，再放下当前会话：反过来的话，会话页「/」上一时没有会话，
				// 根路由守卫会抢先把人带到「对话」的新会话页。
				await navigate({ to: "/new-session/$cwd", params: { cwd: encodeURIComponent(projectCwd) } });
				store.set(activeSessionAtom, null);
			}
			if (paths.length > 0) void window.vetta.conversationTags.forgetConversations(paths);
			await Promise.all(paths.map((path) => deleteSession(projectCwd, path).catch(() => undefined)));
			showToast({
				variant: "success",
				title: branchDeleted
					? t("worktreeCleanup.removedWithBranch", { branch: worktree.branch ?? "" })
					: t("worktreeCleanup.removed"),
				message: paths.length > 0 ? t("worktreeCleanup.removedSessions", { count: paths.length }) : "",
			});
			return true;
		},
		[deleteSession, navigate, store, t],
	);

	return useMemo(() => ({ inspect, remove }), [inspect, remove]);
}

/** 从菜单里删一个 worktree：确认框写清会删哪些会话、会不会丢改动。 */
export function useRemoveWorktree(): (target: CleanupTarget) => Promise<void> {
	const { t } = useTranslation("chat");
	const store = useStore();
	const { inspect, remove } = useWorktreeRemoval();

	return useCallback(
		async (target: CleanupTarget) => {
			const plan = await inspect(target);
			if (!plan) return;
			if (plan.running) {
				showToast({ variant: "info", message: t("worktreeCleanup.running") });
				return;
			}
			const { worktree, sessions } = plan;
			store.set(confirmDialogAtom, {
				title: t("worktreeCleanup.title", { branch: worktree.branch ?? t("newSession.worktree.detached") }),
				message: [
					t("worktreeCleanup.message", { path: worktree.worktreePath }),
					sessions.length > 0 ? t("worktreeCleanup.sessions", { count: sessions.length }) : null,
					lossNote(t, worktree)?.text,
				]
					.filter(Boolean)
					.join("\n\n"),
				confirmLabel: t(sessions.length > 0 ? "worktreeCleanup.confirmWithSessions" : "worktreeCleanup.confirm"),
				variant: "danger",
				onConfirm: () => void remove(plan),
			});
		},
		[inspect, remove, store, t],
	);
}
