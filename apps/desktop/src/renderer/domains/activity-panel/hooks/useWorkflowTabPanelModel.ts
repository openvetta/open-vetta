import { subagentErrorPresentation, subagentObjective, subagentUsageLabel } from "@shared/lib/subagent-presentation";
import { workflowProgressLabel, workflowStatusMeta } from "@shared/lib/workflow-status";
import {
	type ChatConversationItem,
	getSubagentsForSession,
	isSubagentActive,
	isWorkflowTask,
	type SubagentTask,
	selectedWorkflowIdAtom,
	subagentsBySessionAtom,
	workflowDisplayName,
} from "@shared/store/atoms";
import type { WorkflowSwitcherItem } from "@vetta-org/theme-ui/activity";
import { useAtom, useAtomValue } from "jotai";
import { useCallback, useMemo } from "react";
import { useTranslation } from "react-i18next";
import { useSessionHistoryViewer } from "../../conversation/hooks/useSessionHistoryViewer";
import { useActivityRuntimeIds } from "../registry/context";
import { collectRuntimeScoped } from "../services/runtime-scope";

export interface WorkflowTabPanelModel {
	items: WorkflowSwitcherItem[];
	selected: SubagentTask | null;
	messages: ChatConversationItem[];
	emptyLabel: string;
	stopLabel: string;
	noTranscriptLabel: string;
	onSelect: (id: string) => void;
	onStop: (id: string) => void;
}

export function useWorkflowTabPanelModel(): WorkflowTabPanelModel {
	const { t } = useTranslation("chat");
	const runtimeIds = useActivityRuntimeIds();
	const subagentsMap = useAtomValue(subagentsBySessionAtom);
	const [selectedId, setSelectedId] = useAtom(selectedWorkflowIdAtom);

	// Workspaces that aggregate several runtimes (Team) need each workflow's owning
	// runtime to route the interrupt back to the member that spawned it.
	const scoped = useMemo(
		() =>
			collectRuntimeScoped(runtimeIds, (runtimeId) =>
				getSubagentsForSession(subagentsMap, runtimeId).filter(isWorkflowTask),
			),
		[subagentsMap, runtimeIds],
	);
	const workflows = useMemo(() => scoped.map((row) => row.item), [scoped]);
	const runtimeIdByWorkflowId = useMemo(() => new Map(scoped.map((row) => [row.item.id, row.runtimeId])), [scoped]);

	const selected = useMemo(() => {
		if (selectedId) {
			const match = workflows.find((w) => w.id === selectedId);
			if (match) return match;
		}
		return workflows.find((w) => isSubagentActive(w.status)) ?? workflows[0] ?? null;
	}, [workflows, selectedId]);

	const items = useMemo(
		() =>
			workflows.map((task) => {
				const meta = workflowStatusMeta(task.status, t);
				const error = subagentErrorPresentation(task.errorMessage, t);
				return {
					id: task.id,
					name: workflowDisplayName(task),
					progressLabel: workflowProgressLabel(task),
					statusLabel: meta.label,
					statusIcon: meta.icon,
					statusClassName: meta.className,
					objective: subagentObjective(task.task),
					usageLabel: subagentUsageLabel(task.usage, t),
					errorLabel: error?.label,
					errorDetail: error?.detail,
					selected: task.id === selected?.id,
					active: isSubagentActive(task.status),
				};
			}),
		[workflows, selected?.id, t],
	);

	// Read-only live transcript of the child's own jsonl; the child file may not exist
	// yet (queued / just spawning), which leaves the transcript empty.
	const { messages } = useSessionHistoryViewer(selected?.sessionFile);

	const onSelect = useCallback((id: string) => setSelectedId(id), [setSelectedId]);
	const onStop = useCallback(
		(id: string) => {
			const runtimeId = runtimeIdByWorkflowId.get(id);
			if (!runtimeId) return;
			void window.vetta.session.interruptSubagent?.(runtimeId, id);
		},
		[runtimeIdByWorkflowId],
	);

	return {
		items,
		selected,
		messages,
		emptyLabel: t("activityPanel.workflow.empty"),
		stopLabel: t("activityPanel.workflow.stop"),
		noTranscriptLabel: t("activityPanel.workflow.noTranscript"),
		onSelect,
		onStop,
	};
}
