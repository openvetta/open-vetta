import { isFullyApplied } from "@domains/conversation/components/worktree-cleanup";
import type { Project, SessionContextMenuSession } from "@shared/store/atoms";
import {
	automationSessionLinksAtom,
	confirmDialogAtom,
	conversationFilterSource,
	manageSessionsProjectAtom,
	projectContextMenuAtom,
	runningSessionPathsAtom,
	sessionContextMenuAtom,
	sessionDisplayLabel,
} from "@shared/store/atoms";
import { sessionsMapAtom } from "@shared/store/project-atoms";
import { showToast } from "@shared/store/toast-atoms";
import { useAtom, useAtomValue, useSetAtom, useStore } from "jotai";
import { useTranslation } from "react-i18next";
import type { SessionWorktree } from "@/shared/worktrees-ipc";
import type { ProjectsPanelModel } from "../components/sidebar/projects/panel/types";
import { deletableWorktree, discardSnapshotIfUnused } from "../services/worktree-session-delete";

export function useProjectsPanelMenusModel(model: ProjectsPanelModel) {
	const [contextMenu, setContextMenu] = useAtom(sessionContextMenuAtom);
	const [projectMenu, setProjectMenu] = useAtom(projectContextMenuAtom);
	const runningSessionPaths = useAtomValue(runningSessionPathsAtom);
	const setConfirm = useSetAtom(confirmDialogAtom);
	const setManageSessionsProject = useSetAtom(manageSessionsProjectAtom);
	const automationLinks = useAtomValue(automationSessionLinksAtom);
	const { t } = useTranslation("project");
	const store = useStore();

	const clearConversationDisabled =
		projectMenu?.project.isDefault === true &&
		model.defaultSessions.some((session) => runningSessionPaths.has(session.path));

	const clearClawDisabled =
		projectMenu?.project.isDefault === true &&
		model.defaultSessions.some((session) => runningSessionPaths.has(session.path));
	// 项目右键菜单只区分「清空会话 / 清空 Claw」，标签档按其所属来源（对话）处理。
	const defaultScope =
		projectMenu?.project.isDefault === true ? conversationFilterSource(model.defaultConversationFilter) : undefined;

	return {
		contextMenu,
		projectMenu,
		clearConversationDisabled,
		clearClawDisabled,
		defaultScope,
		actions: {
			closeSessionMenu: () => setContextMenu(null),
			closeProjectMenu: () => setProjectMenu(null),
			deleteSession: (session: SessionContextMenuSession) => {
				setContextMenu(null);
				const name = isAgentTeamSession(session) ? session.sessionTitle : sessionDisplayLabel(session);
				// 删掉「同一个会话」自动化绑定的会话会让该自动化暂停，删之前说清楚。
				const boundAutomation = automationLinks.get(session.path);
				const message = t("sidebar.dialogs.deleteSessionMessage", { name });
				// worktree 里运行的会话：查到之后给确认框补一个「同时删除 worktree」（ADR-0172）。
				// 确认框先照常弹出，不等这次查询；有未提交的改动时默认不勾，免得一并丢掉。
				let worktree: SessionWorktree | null = null;
				const onConfirm = (removeWorktree: boolean): void => {
					// 会话没了，它留下的标注就是孤儿；与置顶的清理时机保持一致。
					void window.vetta.conversationTags.forgetConversations([session.path]);
					model.actions.deleteSession(session);
					if (!worktree && !isAgentTeamSession(session)) {
						// 会话运行过的 worktree 已删除、留着快照（#165）：最后一个会话删了，快照也就没人用了。
						const remaining = [...store.get(sessionsMapAtom).values()]
							.flat()
							.filter((item) => item.path !== session.path);
						void discardSnapshotIfUnused(window.vetta.worktrees, session.cwd, remaining);
					}
					if (!worktree || !removeWorktree) return;
					void window.vetta.worktrees.remove(worktree.worktreePath, { force: true }).catch((error: unknown) =>
						showToast({
							variant: "error",
							title: t("sidebar.dialogs.deleteWorktreeFailed"),
							message: error instanceof Error ? error.message : String(error),
						}),
					);
				};
				setConfirm({
					title: t("sidebar.dialogs.deleteSessionTitle"),
					message:
						boundAutomation?.mode === "same-session"
							? `${message}\n\n${t("sidebar.dialogs.deleteBoundSessionHint", { task: boundAutomation.taskName })}`
							: message,
					confirmLabel: t("sidebar.dialogs.deleteConfirm"),
					variant: "danger",
					onConfirm,
				});
				if (isAgentTeamSession(session)) return;
				const siblings = [...store.get(sessionsMapAtom).values()].flat();
				void deletableWorktree(session, siblings)
					.catch(() => null)
					.then((found) => {
						if (!found) return;
						worktree = found;
						// 改动已全部应用到项目目录的 worktree，有未提交的文件也不会丢，照常默认勾上。
						const loses = found.dirty && !isFullyApplied(found.applied);
						const label = t(loses ? "sidebar.dialogs.deleteWorktreeDirty" : "sidebar.dialogs.deleteWorktree", {
							branch: found.branch ?? found.worktreePath,
						});
						setConfirm((current) =>
							current?.onConfirm === onConfirm ? { ...current, checkbox: { label, checked: !loses } } : current,
						);
					});
			},
			archiveProject: (cwd: string) => {
				setProjectMenu(null);
				model.actions.archiveProject(cwd);
			},
			removeProject: (cwd: string) => {
				setProjectMenu(null);
				model.actions.removeProject(cwd);
			},
			manageSessions: (project: Project) => {
				setProjectMenu(null);
				setManageSessionsProject(project);
			},
			clearConversation: (cwd: string) => {
				setProjectMenu(null);
				model.actions.clearConversation(cwd);
			},
			clearClaw: (cwd: string) => {
				setProjectMenu(null);
				model.actions.clearClaw(cwd);
			},
			openClawSettings: () => {
				setProjectMenu(null);
				model.actions.openClawSettings();
			},
		},
	};
}

function isAgentTeamSession(
	session: SessionContextMenuSession,
): session is Extract<SessionContextMenuSession, { readonly kind: "agent-team" }> {
	return "kind" in session && session.kind === "agent-team";
}
