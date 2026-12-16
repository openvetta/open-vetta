import { useAtom } from "jotai";
import { useCallback, useEffect, useState } from "react";
import { useWorktreeLaunchUi } from "./useWorktreeLaunchUi";
import { newSessionWorktreePresetAtom } from "./worktree-choice-atom";
import { PROJECT_DIRECTORY, prepareWorktreeForSend, type WorktreeChoice } from "./worktree-launch";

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
	// 选择记在它所属的项目名下：换了项目，上一个项目的 worktree 选择就不作数了。
	const [picked, setPicked] = useState<{ projectCwd: string | null; choice: WorktreeChoice }>({
		projectCwd,
		choice: PROJECT_DIRECTORY,
	});
	const choice = picked.projectCwd === projectCwd ? picked.choice : PROJECT_DIRECTORY;
	const setChoice = useCallback((next: WorktreeChoice) => setPicked({ projectCwd, choice: next }), [projectCwd]);
	// 项目详情页「在这里开新会话」先选好的 worktree，打开这个项目时取走。
	const [preset, setPreset] = useAtom(newSessionWorktreePresetAtom);
	useEffect(() => {
		if (preset === null || preset.projectCwd !== projectCwd) return;
		setPicked(preset);
		setPreset(null);
	}, [preset, projectCwd, setPreset]);
	const { ui, progressLabel } = useWorktreeLaunchUi();

	const prepare = useCallback(
		async (cwd: string): Promise<string | null | undefined> => {
			if (projectCwd === null || cwd !== projectCwd) return undefined;
			const result = await prepareWorktreeForSend(window.vetta.worktrees, cwd, choice, ui);
			if (!result) return result;
			// worktree 已经建好：再次发送时直接用它，而不是再建一个。
			if (choice.kind === "new" || choice.kind === "pr")
				setChoice({ kind: "existing", path: result.path, branch: result.branch });
			return result.path;
		},
		[choice, projectCwd, setChoice, ui],
	);

	return { projectCwd, choice, onChange: setChoice, progressLabel, prepare };
}
