import type { SessionWorktree } from "@/shared/worktrees-ipc";

interface DeletableSession {
	readonly path: string;
	readonly cwd: string;
}

/**
 * 删除会话时能不能顺带删掉它的 worktree（ADR-0172）：只有 Vetta 在 `~/.vetta/worktrees/` 下建的，
 * 而且没有别的会话还在里面运行。用户自己建的 worktree 一律不提供。
 */
export async function deletableWorktree(
	session: DeletableSession,
	siblings: readonly DeletableSession[],
): Promise<SessionWorktree | null> {
	if (siblings.some((other) => other.path !== session.path && other.cwd === session.cwd)) return null;
	const worktree = await window.vetta.worktrees.describeSession(session.cwd).catch(() => null);
	return worktree?.managed ? worktree : null;
}
