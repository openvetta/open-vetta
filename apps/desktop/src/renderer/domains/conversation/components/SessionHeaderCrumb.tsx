import { pathBasename } from "@shared/lib/utils";
import { conversationBucketCwd, defaultConversationCwdAtom, projectsAtom } from "@shared/store/atoms";
import { useAtomValue } from "jotai";
import { useSessionWorktree, WorktreeBadge } from "./WorktreeBadge";

/**
 * 会话页顶栏标题前的面包屑：「项目 / 标题」，会话在 worktree 里时是「项目 / 分支 / 标题」。
 * 标题由顶栏自己画，这里画到最后一道斜杠为止。
 */
export function SessionHeaderCrumb({ cwd }: { readonly cwd: string | null }): JSX.Element | null {
	const { worktree, refresh } = useSessionWorktree(cwd);
	const projects = useAtomValue(projectsAtom);
	const defaultCwd = useAtomValue(defaultConversationCwdAtom);
	if (!cwd) return null;
	// worktree 会话列在原项目下；「对话」项目的会话跑在它的子目录里：名字都取项目本身的。
	const projectCwd = worktree?.projectCwd ?? conversationBucketCwd(cwd, defaultCwd);
	const projectName = projects.find((project) => project.cwd === projectCwd)?.name ?? pathBasename(projectCwd);

	return (
		<div className="flex min-w-0 shrink items-center gap-2">
			<span title={projectCwd} className="min-w-0 max-w-[10rem] shrink truncate text-[13px] text-muted-foreground">
				{projectName}
			</span>
			<Slash />
			{worktree ? (
				<>
					<WorktreeBadge worktree={worktree} onOpen={refresh} />
					<Slash />
				</>
			) : null}
		</div>
	);
}

function Slash(): JSX.Element {
	// 顶栏给标题留了 ms-1.5，最后一道斜杠收回这段，三段之间的间距才一样宽。
	return (
		<span aria-hidden className="shrink-0 select-none text-[13px] text-muted-foreground/50 last:-me-1.5">
			/
		</span>
	);
}
