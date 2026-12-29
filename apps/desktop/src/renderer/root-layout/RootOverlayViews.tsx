import { AbilityUpdateWatcher } from "../domains/abilities/components/AbilityUpdateWatcher";
import { PluginPackageInstallHost } from "../domains/abilities/components/PluginPackageInstallHost";
import { RemovedWorktreeSessionStage } from "../domains/conversation/components/RemovedWorktreeSessionStage";
import { SandboxUnavailableStage } from "../domains/conversation/components/SandboxUnavailableStage";
import { SwarmStages } from "../domains/swarm/components/SwarmStages";
import { WorktreeWrapUpStage } from "../domains/conversation/components/WorktreeWrapUpStage";
import { FilePreviewDialog } from "../domains/file-preview/components/FilePreviewDialog";
import { KnowledgeDropOverlay } from "../domains/knowledge-base/components/KnowledgeDropOverlay";
import { LaunchTipsDialog } from "../domains/launch-tips";
import { PluginGlobalSlotHost } from "../domains/plugins/components/PluginGlobalSlotHost";
import { SpaceEditorDialog } from "../domains/project/components/SpaceEditorDialog";
import { ExecutionModeMigrationDialog } from "../domains/settings/components/execution-mode-migration/ExecutionModeMigrationDialog";
import { SetupWizard } from "../domains/setup-wizard";
import { ThemeChangeApproval } from "../shared/action-approval/appearance/ThemeChangeApproval";
import { BatchTasksExecutionApproval } from "../shared/action-approval/batch-tasks/BatchTasksExecutionApproval";
import { BatchTasksProjectApproval } from "../shared/action-approval/batch-tasks/BatchTasksProjectApproval";
import { BatchTasksTaskApproval } from "../shared/action-approval/batch-tasks/BatchTasksTaskApproval";
import { GenericActionApproval } from "../shared/action-approval/GenericActionApproval";
import { DomainManageApprovals } from "../shared/action-approval/manage/DomainManageApprovals";
import { NavigationOpenApproval } from "../shared/action-approval/navigation/NavigationOpenApproval";
import { SchedulerCreateApproval } from "../shared/action-approval/scheduler/SchedulerCreateApproval";
import { SchedulerDeleteApproval } from "../shared/action-approval/scheduler/SchedulerDeleteApproval";
import { SchedulerExecutionApproval } from "../shared/action-approval/scheduler/SchedulerExecutionApproval";
import { SchedulerToggleApproval } from "../shared/action-approval/scheduler/SchedulerToggleApproval";
import { SchedulerUpdateApproval } from "../shared/action-approval/scheduler/SchedulerUpdateApproval";
import { DiagnosticsExportDialog } from "../shared/components/DiagnosticsExportDialog";
import { MagpieHandoverDialog } from "../shared/components/MagpieHandoverDialog";
import { UpdateRestartDialog } from "../shared/components/UpdateRestartDialog";
import { Toaster } from "../shared/components/ui/Toaster";
import { ConfirmDialog } from "../shared/components/ui/confirm-dialog";
import { useThemeComponent } from "@vetta-org/theme-sdk";

export function RootOverlayViews(): JSX.Element {
	const ThemedConfirmDialog = useThemeComponent("root.confirmDialog", ConfirmDialog);
	const ThemedFilePreviewDialog = useThemeComponent("root.filePreviewDialog", FilePreviewDialog);
	const ThemedUpdateRestartDialog = useThemeComponent("root.updateRestartDialog", UpdateRestartDialog);
	const ThemedGenericActionApproval = useThemeComponent("root.genericActionApproval", GenericActionApproval);
	const ThemedThemeChangeApproval = useThemeComponent("root.approval.themeChange", ThemeChangeApproval);
	const ThemedNavigationOpenApproval = useThemeComponent("root.approval.navigationOpen", NavigationOpenApproval);
	const ThemedBatchTasksProjectApproval = useThemeComponent(
		"root.approval.batchTasksProject",
		BatchTasksProjectApproval,
	);
	const ThemedBatchTasksTaskApproval = useThemeComponent("root.approval.batchTasksTask", BatchTasksTaskApproval);
	const ThemedBatchTasksExecutionApproval = useThemeComponent(
		"root.approval.batchTasksExecution",
		BatchTasksExecutionApproval,
	);
	const ThemedSchedulerCreateApproval = useThemeComponent("root.approval.schedulerCreate", SchedulerCreateApproval);
	const ThemedSchedulerUpdateApproval = useThemeComponent("root.approval.schedulerUpdate", SchedulerUpdateApproval);
	const ThemedSchedulerDeleteApproval = useThemeComponent("root.approval.schedulerDelete", SchedulerDeleteApproval);
	const ThemedSchedulerToggleApproval = useThemeComponent("root.approval.schedulerToggle", SchedulerToggleApproval);
	const ThemedSchedulerExecutionApproval = useThemeComponent(
		"root.approval.schedulerExecution",
		SchedulerExecutionApproval,
	);
	const ThemedKnowledgeDropOverlay = useThemeComponent("root.knowledgeDropOverlay", KnowledgeDropOverlay);
	const ThemedLaunchTipsDialog = useThemeComponent("root.launchTipsDialog", LaunchTipsDialog);
	const ThemedToaster = useThemeComponent("root.toaster", Toaster);

	return (
		<>
			<ThemedConfirmDialog />
			<ThemedFilePreviewDialog />
			<ThemedUpdateRestartDialog />
			<MagpieHandoverDialog />
			<DiagnosticsExportDialog />
			<ThemedGenericActionApproval />
			<DomainManageApprovals />
			<ThemedThemeChangeApproval />
			<ThemedNavigationOpenApproval />
			<ThemedBatchTasksProjectApproval />
			<ThemedBatchTasksTaskApproval />
			<ThemedBatchTasksExecutionApproval />
			<ThemedSchedulerCreateApproval />
			<ThemedSchedulerUpdateApproval />
			<ThemedSchedulerDeleteApproval />
			<ThemedSchedulerToggleApproval />
			<ThemedSchedulerExecutionApproval />
			<PluginGlobalSlotHost />
			<AbilityUpdateWatcher />
			<PluginPackageInstallHost />
			<SpaceEditorDialog />
			<RemovedWorktreeSessionStage />
			<SandboxUnavailableStage />
			<SwarmStages />
			<WorktreeWrapUpStage />
			<ThemedKnowledgeDropOverlay />
			<ThemedLaunchTipsDialog />
			<ThemedToaster />
			<ExecutionModeMigrationDialog />
			{/* 首次启动引导：盖在其它 overlay 之上；完成后写 localStorage 并通知 SidebarTour */}
			<SetupWizard />
		</>
	);
}
