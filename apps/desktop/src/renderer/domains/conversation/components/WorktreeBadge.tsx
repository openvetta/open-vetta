import { isMac, isWindows } from "@shared/lib/platform";
import { confirmDialogAtom } from "@shared/store/atoms";
import { showToast } from "@shared/store/toast-atoms";
import {
	DropdownMenu,
	DropdownMenuContent,
	DropdownMenuItem,
	DropdownMenuLabel,
	DropdownMenuSeparator,
	DropdownMenuTrigger,
} from "@vetta-org/ui";
import type { TFunction } from "i18next";
import { useSetAtom } from "jotai";
import { useCallback, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import type { ApplyToProjectResult, SessionWorktree } from "@/shared/worktrees-ipc";

/** 冲突文件超过这么多就只列前几个，其余写成「等 N 个」。 */
const LISTED_FILES = 8;

/**
 * 会话页顶栏的分支徽标（ADR-0172）：只在会话的运行目录是 worktree 时出现。
 * 菜单里把 worktree 的改动应用到项目目录，或在 Finder 里打开它。
 */
export function WorktreeBadge({ cwd }: { readonly cwd: string | null }): JSX.Element | null {
	const { t } = useTranslation("chat");
	const setConfirm = useSetAtom(confirmDialogAtom);
	const [worktree, setWorktree] = useState<SessionWorktree | null>(null);
	const [applying, setApplying] = useState(false);

	const refresh = useCallback(async () => {
		if (!cwd) return null;
		const next = await window.vetta.worktrees.describeSession(cwd).catch(() => null);
		setWorktree(next);
		return next;
	}, [cwd]);

	useEffect(() => {
		let cancelled = false;
		setWorktree(null);
		if (!cwd) return;
		const load = () =>
			void window.vetta.worktrees
				.describeSession(cwd)
				.catch(() => null)
				.then((next) => {
					if (!cancelled) setWorktree(next);
				});
		load();
		// 分支留给 AI 起名的会话，第一条消息之后分支会改名；删除、新建也一并刷新。
		const unsubscribe = window.vetta.worktrees.onChanged(load);
		return () => {
			cancelled = true;
			unsubscribe();
		};
	}, [cwd]);

	const apply = useCallback(
		async (path: string) => {
			setApplying(true);
			try {
				reportApplied(t, await window.vetta.worktrees.applyToProject(path));
			} catch (error) {
				showToast({
					variant: "error",
					title: t("worktreeBadge.applyFailed"),
					message: error instanceof Error ? error.message : String(error),
				});
			} finally {
				setApplying(false);
			}
		},
		[t],
	);

	if (!worktree) return null;
	const branch = worktree.branch ?? t("newSession.worktree.detached");

	return (
		<DropdownMenu onOpenChange={(open) => void (open && refresh())}>
			<DropdownMenuTrigger asChild>
				<button
					type="button"
					title={t("worktreeBadge.title", { branch })}
					aria-label={t("worktreeBadge.title", { branch })}
					className="no-drag flex h-7 max-w-[12rem] min-w-0 items-center gap-1.5 rounded-lg px-2 text-[12px] font-medium text-muted-foreground transition-colors hover:bg-accent hover:text-foreground data-[state=open]:bg-accent data-[state=open]:text-foreground"
				>
					<span className="icon-[mdi--source-fork] h-3.5 w-3.5 shrink-0" aria-hidden />
					<span className="min-w-0 truncate">{branch}</span>
				</button>
			</DropdownMenuTrigger>
			<DropdownMenuContent align="end" className="w-72">
				<DropdownMenuLabel className="truncate font-mono text-[11px] font-normal text-muted-foreground">
					{worktree.worktreePath}
				</DropdownMenuLabel>
				<DropdownMenuSeparator />
				<DropdownMenuItem
					disabled={applying}
					onSelect={() =>
						setConfirm({
							title: t("worktreeBadge.applyConfirmTitle"),
							message: t("worktreeBadge.applyConfirmMessage", { branch }),
							confirmLabel: t("worktreeBadge.apply"),
							onConfirm: () => void apply(worktree.worktreePath),
						})
					}
					className="items-start gap-2.5 py-1.5"
				>
					<span className="icon-[solar--import-linear] mt-0.5 h-4 w-4 shrink-0" aria-hidden />
					<span className="min-w-0">
						<span className="block text-[13px] font-medium">{t("worktreeBadge.apply")}</span>
						<span className="block text-[12px] text-muted-foreground">{t("worktreeBadge.applyHint")}</span>
					</span>
				</DropdownMenuItem>
				<DropdownMenuItem
					onSelect={() => void window.vetta.shell.showItemInFolder(worktree.worktreePath)}
					className="gap-2.5"
				>
					<span className="icon-[solar--folder-open-linear] h-4 w-4 shrink-0" aria-hidden />
					<span className="text-[13px]">
						{t(
							isMac
								? "markdown.revealInFinder"
								: isWindows
									? "markdown.revealInExplorer"
									: "markdown.revealInFileManager",
						)}
					</span>
				</DropdownMenuItem>
			</DropdownMenuContent>
		</DropdownMenu>
	);
}

function reportApplied(t: TFunction<"chat">, result: ApplyToProjectResult): void {
	const list = (files: readonly string[]) =>
		files.length > LISTED_FILES
			? `${files.slice(0, LISTED_FILES).join("\n")}\n${t("worktreeBadge.andMore", { count: files.length - LISTED_FILES })}`
			: files.join("\n");
	if (result.conflicts.length > 0) {
		showToast({
			variant: "warning",
			title: t("worktreeBadge.appliedWithConflicts", {
				applied: result.applied.length,
				count: result.conflicts.length,
			}),
			message: list(result.conflicts),
			durationMs: 12_000,
		});
		return;
	}
	if (result.applied.length === 0) {
		showToast({ variant: "info", message: t("worktreeBadge.nothingToApply") });
		return;
	}
	showToast({
		variant: "success",
		title: t("worktreeBadge.applied", { count: result.applied.length }),
		message: result.skipped.length > 0 ? t("worktreeBadge.skipped", { files: list(result.skipped) }) : "",
	});
}
