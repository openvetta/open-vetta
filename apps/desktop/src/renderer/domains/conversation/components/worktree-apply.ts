import { showToast } from "@shared/store/toast-atoms";
import type { TFunction } from "i18next";
import type { ApplyToProjectResult } from "@/shared/worktrees-ipc";

/** 冲突文件超过这么多就只列前几个，其余写成「等 N 个」。 */
const LISTED_FILES = 8;

/** 把 worktree 的改动应用到项目目录，结果（含冲突与失败）用提示条告诉用户。 */
export async function applyWorktreeWithReport(t: TFunction<"chat">, worktreePath: string): Promise<void> {
	try {
		reportApplied(t, await window.vetta.worktrees.applyToProject(worktreePath));
	} catch (error) {
		showToast({
			variant: "error",
			title: t("worktreeBadge.applyFailed"),
			message: error instanceof Error ? error.message : String(error),
		});
	}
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
