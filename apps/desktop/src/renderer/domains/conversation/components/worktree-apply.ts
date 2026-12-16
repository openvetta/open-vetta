import { confirmDialogAtom } from "@shared/store/atoms";
import { prefillNewSessionInputDraft } from "@shared/store/session-input-draft";
import { showToast, type ToastAction } from "@shared/store/toast-atoms";
import { useNavigate } from "@tanstack/react-router";
import type { TFunction } from "i18next";
import { useSetAtom } from "jotai";
import { useCallback } from "react";
import { useTranslation } from "react-i18next";
import type { ApplyToProjectResult } from "@/shared/worktrees-ipc";
import { newSessionWorktreePresetAtom } from "./new-session/worktree/worktree-choice-atom";
import { PROJECT_DIRECTORY } from "./new-session/worktree/worktree-launch";
import { useRemoveWorktree } from "./worktree-cleanup";

/** 文件超过这么多就只列前几个，其余写成「等 N 个」。 */
const LISTED_FILES = 8;

export interface ApplyTarget {
	readonly worktreePath: string;
	readonly branch: string | null;
	/** 冲突交给 Agent 时，在这个项目的项目目录里开新会话。 */
	readonly projectCwd: string;
	/** Vetta 建的：顺利应用后，提示里给一个删除它的入口。 */
	readonly managed: boolean;
}

/**
 * 把 worktree 的改动应用到项目目录（ADR-0172）。不冲突的文件由三方合并直接落地；
 * 两边改了同一处的，问用户要不要交给 Agent：在项目目录开一个新会话，输入框里写好
 * 哪些文件、冲突标记怎么读、合并的要求，用户看过再发。
 *
 * 顺利应用后 worktree 多半没用了，提示里带一个「删除 worktree」，不点就什么也不发生（有人还会接着改再应用）。
 * 交给 Agent 合并时不提示删除：合并还没完，那段话里还指着 worktree 里的文件。
 */
export function useApplyWorktree(): (target: ApplyTarget) => Promise<void> {
	const { t } = useTranslation("chat");
	const setConfirm = useSetAtom(confirmDialogAtom);
	const setPreset = useSetAtom(newSessionWorktreePresetAtom);
	const navigate = useNavigate();
	const removeWorktree = useRemoveWorktree();

	return useCallback(
		async (target: ApplyTarget) => {
			let result: ApplyToProjectResult;
			try {
				result = await window.vetta.worktrees.applyToProject(target.worktreePath);
			} catch (error) {
				showToast({
					variant: "error",
					title: t("worktreeBadge.applyFailed"),
					message: error instanceof Error ? error.message : String(error),
				});
				return;
			}
			const clashes = [...result.conflicts, ...result.unmerged];
			if (clashes.length === 0) {
				reportApplied(
					t,
					result,
					target.managed
						? {
								label: t("worktreeCleanup.removeAction"),
								onClick: () =>
									void removeWorktree({ worktreePath: target.worktreePath, projectCwd: target.projectCwd }),
							}
						: undefined,
				);
				return;
			}
			setConfirm({
				title: t("worktreeBadge.conflictsTitle", { count: clashes.length }),
				message: t("worktreeBadge.conflictsMessage", {
					applied: result.applied.length,
					files: list(t, clashes),
				}),
				confirmLabel: t("worktreeBadge.resolveWithAgent"),
				cancelLabel: t("worktreeBadge.resolveMyself"),
				onConfirm: () => {
					// 草稿要先于跳转写入：新会话页挂载时按项目恢复草稿，跳转后再写会被盖掉。
					prefillNewSessionInputDraft(target.projectCwd, conflictPrompt(t, target, result));
					setPreset({ projectCwd: target.projectCwd, choice: PROJECT_DIRECTORY });
					void navigate({ to: "/new-session/$cwd", params: { cwd: encodeURIComponent(target.projectCwd) } });
				},
			});
		},
		[navigate, removeWorktree, setConfirm, setPreset, t],
	);
}

/** 交给 Agent 的那段话：用绝对路径，会话的运行目录是项目的子目录时也找得到。 */
export function conflictPrompt(t: TFunction<"chat">, target: ApplyTarget, result: ApplyToProjectResult): string {
	const root = result.projectRoot.replace(/[\\/]+$/, "");
	const paths = (files: readonly string[]) => files.map((file) => `- ${root}/${file}`).join("\n");
	const worktree = target.worktreePath;
	return [
		t("worktreeBadge.agentPrompt.intro", {
			branch: target.branch ?? t("newSession.worktree.detached"),
			worktree,
			root,
		}),
		result.conflicts.length > 0 ? t("worktreeBadge.agentPrompt.conflicts", { files: paths(result.conflicts) }) : null,
		result.unmerged.length > 0
			? t("worktreeBadge.agentPrompt.unmerged", { worktree, files: paths(result.unmerged) })
			: null,
		t("worktreeBadge.agentPrompt.outro"),
	]
		.filter(Boolean)
		.join("\n\n");
}

function list(t: TFunction<"chat">, files: readonly string[]): string {
	return files.length > LISTED_FILES
		? `${files.slice(0, LISTED_FILES).join("\n")}\n${t("worktreeBadge.andMore", { count: files.length - LISTED_FILES })}`
		: files.join("\n");
}

/** 留够时间去点「删除 worktree」。 */
const CLEANUP_TOAST_MS = 12_000;

function reportApplied(t: TFunction<"chat">, result: ApplyToProjectResult, cleanup?: ToastAction): void {
	const extra = cleanup ? { action: cleanup, durationMs: CLEANUP_TOAST_MS } : {};
	if (result.applied.length === 0) {
		showToast({
			variant: "info",
			message: [t("worktreeBadge.nothingToApply"), cleanup ? t("worktreeCleanup.afterApply") : null]
				.filter(Boolean)
				.join("\n"),
			...extra,
		});
		return;
	}
	showToast({
		variant: "success",
		title: t("worktreeBadge.applied", { count: result.applied.length }),
		message: [
			cleanup ? t("worktreeCleanup.afterApply") : null,
			result.skipped.length > 0 ? t("worktreeBadge.skipped", { files: list(t, result.skipped) }) : null,
		]
			.filter(Boolean)
			.join("\n\n"),
		...extra,
	});
}
