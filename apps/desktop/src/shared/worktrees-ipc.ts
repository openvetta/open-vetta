/**
 * Git worktree 会话的 IPC 合同（ADR-0172）。两侧共用的类型与通道名；逻辑在
 * `main/worktrees/worktree-service.ts`。
 */

export const WORKTREES_CHANNELS = {
	DESCRIBE_PROJECT: "vetta:worktrees:describe-project",
	CREATE: "vetta:worktrees:create",
	DESCRIBE_SESSION: "vetta:worktrees:describe-session",
	REMOVE: "vetta:worktrees:remove",
	READ_SETUP: "vetta:worktrees:read-setup",
	APPROVE_SETUP: "vetta:worktrees:approve-setup",
	COPY_SETUP_FILES: "vetta:worktrees:copy-setup-files",
	RUN_SETUP_COMMAND: "vetta:worktrees:run-setup-command",
	APPLY_TO_PROJECT: "vetta:worktrees:apply-to-project",
	DESCRIBE_DETAILS: "vetta:worktrees:describe-details",
	/** 主进程推送：有 worktree 新建、删除或分支改了名。 */
	CHANGED: "vetta:worktrees:changed",
} as const;

/** 项目目录以外、会话可以在里面运行的一个 worktree。 */
export interface WorktreeOption {
	readonly path: string;
	readonly branch: string | null;
	/** Vetta 在 `~/.vetta/worktrees/` 下建的；只有这些会随会话一起删除。 */
	readonly managed: boolean;
	/** 这个项目的会话在它里面的运行目录。 */
	readonly sessionCwd: string;
}

export interface ProjectWorktrees {
	readonly toplevel: string;
	/** 项目目录检出的分支；分离 HEAD 时为 null。 */
	readonly currentBranch: string | null;
	/** 本地分支，最近有提交的在前。 */
	readonly branches: readonly string[];
	readonly worktrees: readonly WorktreeOption[];
	/** 新建 worktree 时预填的分支名。 */
	readonly suggestedBranch: string;
}

export interface CreatedWorktree {
	readonly worktreePath: string;
	readonly sessionCwd: string;
	readonly branch: string;
}

/** 项目详情页 worktree 管理区的一行。 */
export interface WorktreeDetail extends WorktreeOption {
	/** 未提交改动的文件数。 */
	readonly changedFiles: number;
	/** 它的分支上、项目目录当前分支没有的提交数；算不出时为 null。 */
	readonly aheadCommits: number | null;
}

/** 会话所在的 worktree，供顶栏徽标与删除确认使用。 */
export interface SessionWorktree {
	readonly worktreePath: string;
	readonly branch: string | null;
	readonly managed: boolean;
	/** 有未提交的改动。 */
	readonly dirty: boolean;
}

/** `.vetta/worktrees.json` 要求的初始化，以及这一版是否已被用户允许执行。 */
export interface WorktreeSetupPlan {
	readonly copy: readonly string[];
	readonly setup: readonly string[];
	readonly hash: string;
	readonly approved: boolean;
}

export interface SetupCommandResult {
	readonly exitCode: number;
	/** 命令输出的末尾一段。 */
	readonly output: string;
}

export interface ApplyToProjectResult {
	readonly applied: readonly string[];
	readonly conflicts: readonly string[];
	readonly skipped: readonly string[];
}
