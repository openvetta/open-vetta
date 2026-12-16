import { confirmDialogAtom } from "@shared/store/atoms";
import { useSetAtom } from "jotai";
import { useCallback, useState } from "react";
import { useTranslation } from "react-i18next";
import {
	PROJECT_DIRECTORY,
	prepareWorktreeForSend,
	type WorktreeChoice,
	type WorktreeLaunchProgress,
} from "./worktree-launch";

/** 失败输出可能很长，确认框里只放最后这些。 */
const OUTPUT_TAIL = 1_500;

export interface NewSessionWorktreeModel {
	/** 可以选 worktree 的项目目录；null 时不显示分支 chip。 */
	readonly projectCwd: string | null;
	readonly choice: WorktreeChoice;
	readonly onChange: (choice: WorktreeChoice) => void;
	/** 正在建 worktree 或跑初始化时，发送按钮上的说明。 */
	readonly progressLabel: string | null;
	/** 发送前调用：undefined 照旧在项目目录，string 是 worktree，null 表示放弃发送。 */
	readonly prepare: (cwd: string) => Promise<string | null | undefined>;
}

/** 新会话页的 worktree 选择与发送前准备（ADR-0172）。 */
export function useNewSessionWorktree(projectCwd: string | null): NewSessionWorktreeModel {
	const { t } = useTranslation("chat");
	const setConfirm = useSetAtom(confirmDialogAtom);
	// 选择记在它所属的项目名下：换了项目，上一个项目的 worktree 选择就不作数了。
	const [picked, setPicked] = useState<{ projectCwd: string | null; choice: WorktreeChoice }>({
		projectCwd,
		choice: PROJECT_DIRECTORY,
	});
	const choice = picked.projectCwd === projectCwd ? picked.choice : PROJECT_DIRECTORY;
	const setChoice = useCallback((next: WorktreeChoice) => setPicked({ projectCwd, choice: next }), [projectCwd]);
	const [progress, setProgress] = useState<WorktreeLaunchProgress | null>(null);

	const ask = useCallback(
		(dialog: { title: string; message: string; confirmLabel: string; cancelLabel: string; danger?: boolean }) =>
			new Promise<boolean>((resolve) => {
				setConfirm({
					title: dialog.title,
					message: dialog.message,
					confirmLabel: dialog.confirmLabel,
					cancelLabel: dialog.cancelLabel,
					variant: dialog.danger ? "danger" : "default",
					onConfirm: () => resolve(true),
					onCancel: () => resolve(false),
				});
			}),
		[setConfirm],
	);

	const prepare = useCallback(
		async (cwd: string): Promise<string | null | undefined> => {
			if (projectCwd === null || cwd !== projectCwd) return undefined;
			const result = await prepareWorktreeForSend(window.vetta.worktrees, cwd, choice, {
				progress: setProgress,
				approveSetup: (commands) =>
					ask({
						title: t("newSession.worktree.setupApproveTitle"),
						message: t("newSession.worktree.setupApproveMessage", { commands: commands.join("\n") }),
						confirmLabel: t("newSession.worktree.setupApproveConfirm"),
						cancelLabel: t("newSession.worktree.setupApproveCancel"),
					}),
				continueAfterFailure: (failure) =>
					ask({
						title: t("newSession.worktree.setupFailedTitle"),
						message: t("newSession.worktree.setupFailedMessage", {
							command: failure.command,
							code: failure.exitCode,
							output: failure.output.slice(-OUTPUT_TAIL).trim(),
						}),
						confirmLabel: t("newSession.worktree.setupFailedConfirm"),
						cancelLabel: t("newSession.worktree.setupFailedCancel"),
					}),
				reportError: (error) =>
					setConfirm({
						title: t("newSession.worktree.createFailedTitle"),
						message: error instanceof Error ? error.message : String(error),
						confirmLabel: t("newSession.worktree.close"),
						variant: "danger",
						onConfirm: () => {},
					}),
			});
			// 新建的 worktree 已经存在：再次发送时应当直接用它，而不是再建一个同名分支。
			if (typeof result === "string" && choice.kind === "new")
				setChoice({ kind: "existing", path: result, branch: choice.branch });
			return result;
		},
		[ask, choice, projectCwd, setChoice, setConfirm, t],
	);

	const progressLabel =
		progress === null
			? null
			: progress.step === "create"
				? t("newSession.worktree.creating")
				: t("newSession.worktree.settingUp", { index: progress.index + 1, total: progress.total });

	return { projectCwd, choice, onChange: setChoice, progressLabel, prepare };
}
