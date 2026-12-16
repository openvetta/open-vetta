import { useProjectActions } from "@domains/project/hooks/useProjects";
import { activeSessionAtom, confirmDialogAtom, sessionsMapAtom } from "@shared/store/atoms";
import { showToast } from "@shared/store/toast-atoms";
import { useNavigate } from "@tanstack/react-router";
import type { TFunction } from "i18next";
import { useStore } from "jotai";
import { useCallback } from "react";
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

/**
 * 收尾一个 worktree（ADR-0172）：删掉它，连同在里面运行的会话。worktree 一删，这些会话就再也打不开，
 * 所以一并删除，不留打不开的会话。确认框写清会丢什么：改动已全部应用到项目目录时说明不会丢；
 * 还有留待合并的文件、或没应用的改动时提醒。只处理 Vetta 建的 worktree。
 */
export function useRemoveWorktree(): (target: CleanupTarget) => Promise<void> {
	const { t } = useTranslation("chat");
	const store = useStore();
	const navigate = useNavigate();
	const { deleteSession } = useProjectActions();

	return useCallback(
		async ({ worktreePath, projectCwd }: CleanupTarget) => {
			const worktree: SessionWorktree | null = await window.vetta.worktrees
				.describeSession(worktreePath)
				.catch(() => null);
			if (!worktree?.managed) return;
			const removing = worktree.worktreePath;
			const sessions = [
				...new Map(
					[...store.get(sessionsMapAtom).values()]
						.flat()
						.filter((session) => insideWorktree(worktree.worktreePath, session.cwd))
						.map((session) => [session.path, session]),
				).values(),
			];
			const running = new Set(await window.vetta.session.listRunning().catch(() => [] as string[]));
			if (sessions.some((session) => running.has(session.path))) {
				showToast({ variant: "info", message: t("worktreeCleanup.running") });
				return;
			}
			const branch = worktree.branch ?? t("newSession.worktree.detached");
			const loss = isFullyApplied(worktree.applied)
				? t("worktreeCleanup.safe")
				: worktree.applied?.current && worktree.applied.unresolved > 0
					? t("worktreeCleanup.unresolved", { count: worktree.applied.unresolved })
					: worktree.dirty
						? t("worktreeCleanup.dirty")
						: null;
			store.set(confirmDialogAtom, {
				title: t("worktreeCleanup.title", { branch }),
				message: [
					t("worktreeCleanup.message", { path: worktree.worktreePath }),
					sessions.length > 0 ? t("worktreeCleanup.sessions", { count: sessions.length }) : null,
					loss,
				]
					.filter(Boolean)
					.join("\n\n"),
				confirmLabel: t(sessions.length > 0 ? "worktreeCleanup.confirmWithSessions" : "worktreeCleanup.confirm"),
				variant: "danger",
				onConfirm: () => void remove(),
			});

			async function remove(): Promise<void> {
				let branchDeleted: boolean;
				try {
					({ branchDeleted } = await window.vetta.worktrees.remove(removing, { force: true }));
				} catch (error) {
					showToast({
						variant: "error",
						title: t("worktreeCleanup.failed"),
						message: error instanceof Error ? error.message : String(error),
					});
					return;
				}
				const paths = sessions.map((session) => session.path);
				const activePath = store.get(activeSessionAtom)?.sessionPath;
				if (paths.length > 0) void window.vetta.conversationTags.forgetConversations(paths);
				await Promise.all(paths.map((path) => deleteSession(projectCwd, path).catch(() => undefined)));
				if (activePath && paths.includes(activePath)) {
					store.set(activeSessionAtom, null);
					void navigate({ to: "/new-session/$cwd", params: { cwd: encodeURIComponent(projectCwd) } });
				}
				showToast({
					variant: "success",
					title: branchDeleted ? t("worktreeCleanup.removedWithBranch", { branch }) : t("worktreeCleanup.removed"),
					message: paths.length > 0 ? t("worktreeCleanup.removedSessions", { count: paths.length }) : "",
				});
			}
		},
		[deleteSession, navigate, store, t],
	);
}
