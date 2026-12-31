import { useNarrowScreen } from "@shared/hooks/useNarrowScreen";
import { pathBasename } from "@shared/lib/utils";
import {
	activeSessionAtom,
	conversationBucketCwd,
	defaultConversationCwdAtom,
	inlineFilePreviewAtom,
	projectDisplayName,
	projectsAtom,
} from "@shared/store/atoms";
import { useNavigate } from "@tanstack/react-router";
import { Tooltip } from "@vetta-org/ui/tooltip";
import { useAtomValue, useSetAtom } from "jotai";
import { useTranslation } from "react-i18next";
import { useRemoteSessionHost } from "@shared/hooks/useRemoteSessionHost";
import { useSessionWorktree, WorktreeBadge } from "./WorktreeBadge";

/**
 * 会话页顶栏标题前的面包屑：「项目 / 标题」，会话在 worktree 里时是「项目 / 分支 / 标题」。
 * 标题由顶栏自己画，这里画到最后一道斜杠为止。窄屏时项目名收起，分支只留图标。
 *
 * `inTab`：放在独立模式的会话标签里。项目名是标签的一部分，点击切回对话而不是离开会话页；
 * 「对话」项目不写项目名，免得读成「对话 / 对话」。窄屏时整段不显示。分支菜单照常可用。
 * 远程项目在项目名后面加一个服务器图标；悬停图标弹出主机名、连接目标与远端路径；
 * 窄屏图标收起时，标签自己的悬停提示里也有（见 useSessionTabTitle）。
 */
export function SessionHeaderCrumb({
	cwd,
	inTab = false,
}: {
	readonly cwd: string | null;
	readonly inTab?: boolean;
}): JSX.Element | null {
	const { t } = useTranslation("chat");
	const remoteHost = useRemoteSessionHost(inTab ? cwd : null);
	const { worktree, refresh } = useSessionWorktree(cwd);
	const projects = useAtomValue(projectsAtom);
	const defaultCwd = useAtomValue(defaultConversationCwdAtom);
	const narrow = useNarrowScreen();
	const navigate = useNavigate();
	const setActiveSession = useSetAtom(activeSessionAtom);
	const activeSession = useAtomValue(activeSessionAtom);
	const setInlineFilePreview = useSetAtom(inlineFilePreviewAtom);
	if (!cwd) return null;
	// worktree 会话列在原项目下；「对话」项目的会话跑在它的子目录里：名字都取项目本身的。
	const projectCwd = worktree?.projectCwd ?? conversationBucketCwd(cwd, defaultCwd);
	const project = projects.find((item) => item.cwd === projectCwd);
	const projectName = project ? projectDisplayName(project) : pathBasename(projectCwd);
	// 「对话」项目没有详情页。
	const linked = !inTab && project !== undefined && !project.isDefault;
	const showProject = !narrow && !(inTab && project?.isDefault);
	if (!showProject && (!worktree || (inTab && narrow))) return null;

	const openProject = (): void => {
		void (async () => {
			// 与侧边栏点项目一致：进详情页后不再有当前会话。
			setInlineFilePreview(null);
			await navigate({ to: "/project/$cwd", params: { cwd: encodeURIComponent(projectCwd) } });
			setActiveSession(null);
		})();
	};

	return (
		<div className="flex min-w-0 shrink items-center gap-2">
			{showProject ? (
				<>
					{linked ? (
						<button
							type="button"
							onClick={openProject}
							title={t("sessionCrumb.openProject", { name: projectName })}
							className="no-drag min-w-0 max-w-[10rem] shrink truncate text-[13px] text-muted-foreground outline-none transition-colors hover:text-foreground focus-visible:text-foreground"
						>
							{projectName}
						</button>
					) : (
						<span
							title={projectCwd}
							className="min-w-0 max-w-[10rem] shrink truncate text-[13px] text-muted-foreground"
						>
							{projectName}
						</span>
					)}
					{remoteHost ? (
						<Tooltip
							delay={100}
							content={
								<span className="flex min-w-0 flex-col gap-0.5">
									<span className="font-medium">{remoteHost.label}</span>
									{remoteHost.target ? (
										<span className="break-all text-muted-foreground">{remoteHost.target}</span>
									) : null}
									<span className="break-all text-muted-foreground">{remoteHost.remotePath}</span>
								</span>
							}
						>
							{/* 标签的点击范围盖住整格，图标要浮在它上面才能悬停；上下左右多留几像素好对准。 */}
							<span
								role="img"
								aria-label={remoteHost.label}
								className="pointer-events-auto relative z-10 -my-1.5 -mr-1.5 -ml-2 flex shrink-0 p-1.5 text-primary"
							>
								<span aria-hidden className="icon-[solar--server-2-linear] h-3.5 w-3.5" />
							</span>
						</Tooltip>
					) : null}
					<Slash />
				</>
			) : null}
			{worktree ? (
				<>
					<WorktreeBadge
						worktree={worktree}
						session={activeSession ? { path: activeSession.sessionPath, cwd: activeSession.cwd } : undefined}
						onOpen={refresh}
						compact={narrow}
						// 标签的点击范围盖住整格（见 StandaloneTabsView），徽标要浮在它上面才点得到。
						className={inTab ? "pointer-events-auto relative z-10" : undefined}
					/>
					<Slash />
				</>
			) : null}
		</div>
	);
}

function Slash(): JSX.Element {
	// 顶栏左簇 gap-1、标题 ms-1.5，合起来比这里的 gap-2 多 2px；最后一道斜杠收回这 2px，两边才一样宽。
	return (
		<span aria-hidden className="shrink-0 select-none text-[13px] text-muted-foreground/50 last:-me-0.5">
			/
		</span>
	);
}
