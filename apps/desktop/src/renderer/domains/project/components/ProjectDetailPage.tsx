import { ActivityPanel } from "@domains/activity-panel/components/ActivityPanel";
import { ProjectDetailHeaderActions, ProjectDetailPageView } from "@vetta-org/theme-ui/project";
import { useSetAtom } from "jotai";
import { motion } from "motion/react";
import { useEffect } from "react";
import { pageHeaderImmersiveAtom, pageHeaderRightSlotAtom } from "@shared/store/atoms";
import { BatchQueueStatus } from "./BatchQueueStatus";
import { useProjectDetailPageModel } from "../hooks/useProjectDetailPageModel";
import { useProjectRemoteHost } from "../hooks/useProjectRemoteHost";
import { useActiveSessionRuntimeIds } from "@shared/workspace/active-session-runtime";
import { createActivityWorkspace } from "@shared/workspace/activity-workspace";
import { useParams } from "@tanstack/react-router";
import { useOpenProjectSession } from "@shared/app-shell/session-open-context";
import { isSshProjectUri } from "@vetta/ssh-transport/project-uri";
import { OrphanRemoteProjectGuard } from "./orphan-remote/OrphanRemoteProjectGuard";
import { ProjectWorktreesSection } from "./ProjectWorktreesSection";

const easeOut = [0.22, 1, 0.36, 1] as const;

export function ProjectDetailPage(): JSX.Element {
	const { cwd } = useParams({ strict: false }) as { cwd?: string };
	return (
		<OrphanRemoteProjectGuard cwd={cwd ? decodeURIComponent(cwd) : null}>
			<ProjectDetailPageContent />
		</OrphanRemoteProjectGuard>
	);
}

function ProjectDetailPageContent(): JSX.Element {
	const onOpenSession = useOpenProjectSession();
	const model = useProjectDetailPageModel(onOpenSession);
	const activeRuntimeIds = useActiveSessionRuntimeIds();
	const setHeaderRightSlot = useSetAtom(pageHeaderRightSlotAtom);
	const setHeaderImmersive = useSetAtom(pageHeaderImmersiveAtom);
	const { headerActions } = model;
	const remote = useProjectRemoteHost(model.decodedCwd);

	// 按钮组放进全局页头而不是主栏：活动面板打开时它留在面板上方，不会被挤走。
	useEffect(() => {
		setHeaderRightSlot(<ProjectDetailHeaderActions {...headerActions} />);
		return () => setHeaderRightSlot(null);
	}, [headerActions, setHeaderRightSlot]);

	// 沉浸式顶栏：内容滚到顶栏下面渐隐，活动面板从顶栏下方开始，与会话页一致。
	useEffect(() => {
		setHeaderImmersive(true);
		return () => setHeaderImmersive(false);
	}, [setHeaderImmersive]);

	const batchSection =
		model.isBatch && model.batchProject ? (
			<motion.div
				className="px-4 pb-4 @md:px-8"
				initial={{ opacity: 0, y: 10 }}
				animate={{ opacity: 1, y: 0 }}
				transition={{ duration: 0.5, delay: 0.2, ease: easeOut }}
			>
				<BatchQueueStatus project={model.batchProject} />
			</motion.div>
		) : null;

	return (
		<ProjectDetailPageView
			activityPanel={
				<ActivityPanel
					pluginScenario={model.activityPanelScenario}
					workspace={createActivityWorkspace(model.decodedCwd, model.decodedCwd, activeRuntimeIds)}
				/>
			}
			batchSection={batchSection}
			worktreeSection={
				model.isBatch || isSshProjectUri(model.decodedCwd) ? null : (
					<ProjectWorktreesSection key={model.decodedCwd} projectCwd={model.decodedCwd} />
				)
			}
			content={model.content}
			createdAtLabel={model.createdAtLabel}
			cwd={remote?.remotePath ?? model.cwd}
			remote={remote}
			displayName={model.displayName}
			editorFocused={model.editorFocused}
			isDirty={model.isDirty}
			labels={model.labels}
			loading={model.loading}
			onContentChange={model.onContentChange}
			onEditorBlur={model.onEditorBlur}
			onEditorFocus={model.onEditorFocus}
			onSave={model.onSave}
			onShowInFolder={model.onShowInFolder}
			projectTypeLabel={model.projectTypeLabel}
			saveStatus={model.saveStatus}
			sessionCountLabel={model.sessionCountLabel}
			recentSessions={model.recentSessions}
			automations={model.automations}
			runningSessionCount={model.runningSessionCount}
			runningTaskCount={model.runningTaskCount}
			activeDocument={model.activeDocument}
			mode={model.mode}
			onModeChange={model.onModeChange}
			theme={model.theme}
			onDocumentChange={model.onDocumentChange}
			onOpenRecentSession={model.onOpenRecentSession}
			onOpenAutomation={model.onOpenAutomation}
			onOpenAllAutomations={model.onOpenAllAutomations}
			taskCountLabel={model.taskCountLabel}
			textareaRef={model.textareaRef}
		/>
	);
}
