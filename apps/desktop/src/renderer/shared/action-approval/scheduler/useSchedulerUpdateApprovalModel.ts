import { type AutomationDraftDefaults, automationDraftFrom } from "@domains/scheduler/automation-draft";
import { useAutomationDraftDefaults } from "@domains/scheduler/hooks/useAutomationDraftDefaults";
import type { AutomationTaskPatch } from "@preload/api";
import { type ScheduledTask, scheduledTasksAtom } from "@shared/store/atoms";
import { useAtomValue } from "jotai";
import { useCallback, useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { useActionApproval } from "../useActionApproval";
import { type SchedulerEditableData, toSchedulerApprovalJsonData } from "./SchedulerApprovalFields";
import type { SchedulerEditApprovalDrawerViewProps } from "./SchedulerEditApprovalDrawerView";

interface UpdateTaskInput {
	operation: "update";
	taskId: string;
	data: AutomationTaskPatch;
	approvalUi?: string;
}

export type SchedulerUpdateApprovalPhase = "loading" | "not_found" | "ready";

export interface SchedulerUpdateApprovalModel {
	readonly approvalId: string;
	readonly phase: SchedulerUpdateApprovalPhase;
	readonly drawer: SchedulerEditApprovalDrawerViewProps;
}

interface ApprovalSessionState {
	readonly approvalId: string | null;
	readonly task: ScheduledTask | undefined;
	readonly data: SchedulerEditableData | null;
	readonly loading: boolean;
	readonly loadError: string | null;
}

const EMPTY_SESSION: ApprovalSessionState = {
	approvalId: null,
	task: undefined,
	data: null,
	loading: false,
	loadError: null,
};

/** 当前任务叠加 agent 提交的补丁；补丁里的 null 表示清除该可选项。 */
function mergeTaskWithPatch(
	task: ScheduledTask,
	patch: AutomationTaskPatch,
	defaults: AutomationDraftDefaults,
): SchedulerEditableData {
	// agentProfileId 不在 action 的数据结构里：这里始终沿用任务原有的设置。
	const { model, notification, precheck, agentProfileId: _agentProfileId, ...rest } = patch;
	return automationDraftFrom(
		{
			...task,
			...rest,
			model: model === null ? undefined : (model ?? task.model),
			precheck: precheck === null ? undefined : (precheck ?? task.precheck),
			notification: notification === null ? undefined : (notification ?? task.notification),
		},
		defaults,
	);
}

export function useSchedulerUpdateApprovalModel(): SchedulerUpdateApprovalModel | null {
	const approval = useActionApproval("scheduler.update");
	const tasks = useAtomValue(scheduledTasksAtom);
	const { t } = useTranslation("common");
	const defaults = useAutomationDraftDefaults();

	const approvalId = approval?.request.approvalId ?? null;
	const input = (approval?.request.input as unknown as UpdateTaskInput | undefined) ?? null;

	const inputRef = useRef(input);
	inputRef.current = input;
	const tasksRef = useRef(tasks);
	tasksRef.current = tasks;
	const defaultsRef = useRef(defaults);
	defaultsRef.current = defaults;
	const tRef = useRef(t);
	tRef.current = t;

	const [session, setSession] = useState<ApprovalSessionState>(EMPTY_SESSION);

	// 严格按 approvalId 初始化一次表单状态，避免倒计时/atom/defaults 引用刷新触发重置或循环渲染。
	useEffect(() => {
		const currentInput = inputRef.current;
		if (!approvalId || !currentInput) {
			setSession(EMPTY_SESSION);
			return;
		}

		const cachedTask = tasksRef.current.find((candidate) => candidate.id === currentInput.taskId);
		console.info(
			`[action-approval:scheduler.update] request ${JSON.stringify({
				approvalId,
				input: currentInput,
				cachedTaskCount: cachedTask ? 1 : 0,
				cachedTask,
			})}`,
		);

		if (cachedTask) {
			const mergedData = mergeTaskWithPatch(cachedTask, currentInput.data, defaultsRef.current);
			console.info(
				`[action-approval:scheduler.update] source ${JSON.stringify({
					approvalId,
					source: "atom",
					task: cachedTask,
				})}`,
			);
			console.info(
				`[action-approval:scheduler.update] merged ${JSON.stringify({
					approvalId,
					currentTask: cachedTask,
					agentPatch: currentInput.data,
					mergedData,
				})}`,
			);
			setSession({
				approvalId,
				task: cachedTask,
				data: mergedData,
				loading: false,
				loadError: null,
			});
			return;
		}

		let cancelled = false;
		setSession({
			approvalId,
			task: undefined,
			data: null,
			loading: true,
			loadError: null,
		});

		void window.vetta.scheduler
			.getTasks()
			.then((listed) => {
				if (cancelled) return;
				const currentTask = listed.find((candidate) => candidate.id === currentInput.taskId);
				console.info(
					`[action-approval:scheduler.update] query ${JSON.stringify({
						approvalId,
						requestedTaskId: currentInput.taskId,
						returnedTaskIds: listed.map((candidate) => candidate.id),
						matchedTask: currentTask,
					})}`,
				);
				if (!currentTask) {
					setSession({
						approvalId,
						task: undefined,
						data: null,
						loading: false,
						loadError: tRef.current("schedulerApproval.updateNotFound"),
					});
					return;
				}
				const mergedData = mergeTaskWithPatch(currentTask, currentInput.data, defaultsRef.current);
				console.info(
					`[action-approval:scheduler.update] merged ${JSON.stringify({
						approvalId,
						currentTask,
						agentPatch: currentInput.data,
						mergedData,
					})}`,
				);
				setSession({
					approvalId,
					task: currentTask,
					data: mergedData,
					loading: false,
					loadError: null,
				});
			})
			.catch((error: unknown) => {
				console.error(
					`[action-approval:scheduler.update] query-failed ${JSON.stringify({
						approvalId,
						requestedTaskId: currentInput.taskId,
						error,
					})}`,
				);
				if (!cancelled) {
					setSession({
						approvalId,
						task: undefined,
						data: null,
						loading: false,
						loadError: tRef.current("schedulerApproval.updateLoadFailed"),
					});
				}
			});

		return () => {
			cancelled = true;
		};
	}, [approvalId]);

	const handleChange = useCallback((nextData: SchedulerEditableData) => {
		setSession((prev) => (prev.approvalId ? { ...prev, data: nextData } : prev));
	}, []);

	if (!approval || !input) return null;

	const { request, responding, error, approve, reject } = approval;
	const baseLabels = {
		reject: t("actionApproval.reject"),
		submit: t("schedulerApproval.confirmUpdate"),
		submitting: t("schedulerApproval.updating"),
		taskId: t("schedulerApproval.taskId"),
		permission: t("actionApproval.permission", { permission: request.permission }),
	};

	const isSessionCurrent = session.approvalId === request.approvalId;
	if (!isSessionCurrent || session.loading) {
		return {
			approvalId: request.approvalId,
			phase: "loading",
			drawer: {
				title: t("schedulerApproval.updateTitle"),
				description: request.summary,
				loadingMessage: t("schedulerApproval.loadingCurrentTask"),
				responding,
				countdown: approval.countdown.formatted,
				labels: baseLabels,
				onReject: reject,
			},
		};
	}

	if (!session.task || !session.data) {
		return {
			approvalId: request.approvalId,
			phase: "not_found",
			drawer: {
				title: t("schedulerApproval.updateTitle"),
				description: request.summary,
				loadError: session.loadError,
				responding,
				countdown: approval.countdown.formatted,
				labels: baseLabels,
				onReject: reject,
			},
		};
	}

	const currentData = session.data;
	return {
		approvalId: request.approvalId,
		phase: "ready",
		drawer: {
			title: t("schedulerApproval.updateTitle"),
			description: request.summary,
			value: currentData,
			taskId: input.taskId,
			error,
			responding,
			countdown: approval.countdown.formatted,
			labels: baseLabels,
			onChange: handleChange,
			onReject: reject,
			onSubmit: () => {
				const approvedInput = {
					operation: "update" as const,
					taskId: input.taskId,
					data: toSchedulerApprovalJsonData(currentData, "update"),
					approvalUi: input.approvalUi ?? "scheduler.update",
				};
				console.info(
					`[action-approval:scheduler.update] submit ${JSON.stringify({
						approvalId: request.approvalId,
						input: approvedInput,
					})}`,
				);
				approve(approvedInput);
			},
		},
	};
}
