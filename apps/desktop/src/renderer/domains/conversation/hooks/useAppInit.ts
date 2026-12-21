import { useBatchTasks } from "@domains/batch-tasks/hooks/useBatchTasks";
import { useProjectActions } from "@domains/project/hooks/useProjects";
import {
	defaultConversationCwdAtom,
	defaultImConversationCwdAtom,
	knowledgeBaseEnabledAtom,
	knowledgeProcessingCwdAtom,
	persistDefaultConversationCwd,
	sessionExecutionModeAtom,
	setLinkOpenTargetAtom,
	workspacePathAtom,
} from "@shared/store/atoms";
import { modelCatalog } from "@shared/store/model-catalog";
import { useSetAtom } from "jotai";
import { useEffect } from "react";
import { DESKTOP_DEFAULT_EXECUTION_MODE } from "@/shared/execution-mode-defaults";

export function useAppInit(): void {
	const setWorkspacePath = useSetAtom(workspacePathAtom);
	const setDefaultConversationCwd = useSetAtom(defaultConversationCwdAtom);
	const setDefaultImConversationCwd = useSetAtom(defaultImConversationCwdAtom);
	const setSessionExecutionMode = useSetAtom(sessionExecutionModeAtom);
	const setKnowledgeBaseEnabled = useSetAtom(knowledgeBaseEnabledAtom);
	const setKnowledgeProcessingCwd = useSetAtom(knowledgeProcessingCwdAtom);
	const setLinkOpenTarget = useSetAtom(setLinkOpenTargetAtom);
	const { refreshProjects } = useProjectActions();
	const { refreshProjects: refreshBatchProjects } = useBatchTasks();

	useEffect(() => {
		// Sync workspace path from config file
		void window.vetta.config.get().then((config) => {
			if (config.workspacePath) {
				setWorkspacePath(config.workspacePath);
				localStorage.setItem("vetta-workspace-path", config.workspacePath);
			}
			if (config.defaultConversationCwd) {
				setDefaultConversationCwd(config.defaultConversationCwd);
				persistDefaultConversationCwd(config.defaultConversationCwd);
			}
			if (config.defaultImConversationCwd) {
				setDefaultImConversationCwd(config.defaultImConversationCwd);
			}
			const executionMode = config.defaultExecutionMode ?? DESKTOP_DEFAULT_EXECUTION_MODE;
			setSessionExecutionMode(executionMode);
			localStorage.setItem("vetta-session-execution-mode", executionMode);
			setKnowledgeBaseEnabled(config.knowledgeBase?.enabled === true);
			setLinkOpenTarget(config.linkOpenTarget === "system" ? "system" : "builtin");
			if (config.knowledgeProcessingCwd) {
				setKnowledgeProcessingCwd(config.knowledgeProcessingCwd);
			}
		});
		// 只预热模型目录，避免异步启动读取覆盖已打开会话或新会话页解析出的选择。
		void modelCatalog.revalidate();
		void refreshProjects().catch(console.error);
		void refreshBatchProjects().catch(console.error);
		// 远程模型 & credits 余额已由 useAuth 在 token 变化时统一拉取，这里不再重复。
		// 注意：此处之前有一段 cleanup `currentUnsubscribe?.()`，但 useAppInit
		// 挂在 RootLayout 上、与应用同生命周期，cleanup 永远不会触发——已删除。
		// session 订阅的清理统一由 useSessionManager.openSession 管理。
	}, [
		setWorkspacePath,
		setDefaultConversationCwd,
		setSessionExecutionMode,
		refreshProjects,
		refreshBatchProjects,
		setDefaultImConversationCwd,
		setKnowledgeBaseEnabled,
		setKnowledgeProcessingCwd,
		setLinkOpenTarget,
	]);
}
