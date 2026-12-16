import { ipcMain } from "electron";
import { WORKTREES_CHANNELS } from "../../shared/worktrees-ipc.js";
import {
	applyWorktreeToProject,
	approveWorktreeSetup,
	copyWorktreeSetupFiles,
	createProjectWorktree,
	describeProjectWorktrees,
	describeSessionWorktree,
	readWorktreeSetup,
	removeManagedWorktree,
	runWorktreeSetupCommand,
} from "../worktrees/worktree-service.js";

function path(value: unknown, name: string): string {
	if (typeof value !== "string" || !value.trim()) throw new Error(`Invalid ${name}`);
	return value;
}

function record(value: unknown): Record<string, unknown> {
	return typeof value === "object" && value !== null ? (value as Record<string, unknown>) : {};
}

/** Git worktree 会话的 Renderer 入口（ADR-0172）。 */
export function registerWorktreesIpc(): () => void {
	const handlers: Record<string, (...args: unknown[]) => unknown> = {
		[WORKTREES_CHANNELS.DESCRIBE_PROJECT]: (cwd) => describeProjectWorktrees(path(cwd, "projectCwd")),
		[WORKTREES_CHANNELS.CREATE]: (input) => {
			const fields = record(input);
			return createProjectWorktree({
				projectCwd: path(fields.projectCwd, "projectCwd"),
				branch: path(fields.branch, "branch"),
				...(typeof fields.startPoint === "string" ? { startPoint: fields.startPoint } : {}),
			});
		},
		[WORKTREES_CHANNELS.DESCRIBE_SESSION]: (cwd) => describeSessionWorktree(path(cwd, "sessionCwd")),
		[WORKTREES_CHANNELS.REMOVE]: (worktree, force) =>
			removeManagedWorktree(path(worktree, "worktreePath"), force === true),
		[WORKTREES_CHANNELS.READ_SETUP]: (worktree) => readWorktreeSetup(path(worktree, "worktreePath")),
		[WORKTREES_CHANNELS.APPROVE_SETUP]: (worktree, hash) =>
			approveWorktreeSetup(path(worktree, "worktreePath"), path(hash, "hash")),
		[WORKTREES_CHANNELS.COPY_SETUP_FILES]: (worktree) => copyWorktreeSetupFiles(path(worktree, "worktreePath")),
		[WORKTREES_CHANNELS.RUN_SETUP_COMMAND]: (worktree, index) => {
			if (typeof index !== "number" || !Number.isInteger(index) || index < 0) throw new Error("Invalid index");
			return runWorktreeSetupCommand(path(worktree, "worktreePath"), index);
		},
		[WORKTREES_CHANNELS.APPLY_TO_PROJECT]: (worktree) => applyWorktreeToProject(path(worktree, "worktreePath")),
	};
	for (const [channel, handler] of Object.entries(handlers)) {
		ipcMain.handle(channel, (_event, ...args: unknown[]) => handler(...args));
	}
	return () => {
		for (const channel of Object.keys(handlers)) ipcMain.removeHandler(channel);
	};
}
