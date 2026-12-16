import { bindCapability, type CapabilityRegistry } from "@vetta/capability-runtime";
import {
	CAPABILITY_ERROR_CODES,
	CapabilityError,
	type CapabilityErrorCode,
	type Disposable,
	DOMAIN_SCHEDULER_CAPABILITIES,
} from "@vetta-org/capability-sdk";
import type { ScheduledTask } from "../../shared/automation.js";
import { SchedulerServiceError } from "../scheduler/scheduler-error.js";
import type { SchedulerService } from "../scheduler/scheduler-service.js";

const DOMAIN_SCHEDULER_PROVIDER_OWNER = "vetta.domain.scheduler";

export type SchedulerCapabilityService = Pick<
	SchedulerService,
	| "listTasks"
	| "getTask"
	| "getHistory"
	| "createTask"
	| "updateTask"
	| "deleteTask"
	| "setEnabled"
	| "runNow"
	| "abort"
>;

function assertNotAborted(signal: AbortSignal): void {
	if (signal.aborted) {
		throw new CapabilityError(CAPABILITY_ERROR_CODES.ABORTED, "Capability invocation was aborted");
	}
}

/** 定时任务的能力接口不含 Claw 发送与智能体设置，只在桌面自动化页配置。 */
function schedulerTaskForCapability({
	notifyClaw: _notifyClaw,
	agentProfileId: _agentProfileId,
	...task
}: ScheduledTask) {
	return task;
}

function mapSchedulerErrorCode(code: string): CapabilityErrorCode {
	switch (code) {
		case "SCHEDULER_TASK_NOT_FOUND":
			return CAPABILITY_ERROR_CODES.NOT_FOUND;
		case "SCHEDULER_TASK_RUNNING":
			return CAPABILITY_ERROR_CODES.CONFLICT;
		case "SCHEDULER_TASK_INVALID_INPUT":
		case "SCHEDULER_SCHEDULE_INVALID":
		case "SCHEDULER_SCHEDULE_PAST":
		case "SCHEDULER_PROJECT_INVALID":
		case "SCHEDULER_SESSION_INVALID":
			return CAPABILITY_ERROR_CODES.INVALID_INPUT;
		default:
			return CAPABILITY_ERROR_CODES.PROVIDER_FAILED;
	}
}

function mapSchedulerError(error: unknown): never {
	if (!(error instanceof SchedulerServiceError)) throw error;
	const details: Record<string, unknown> = {
		...(error.details ?? {}),
		schedulerErrorCode: error.code,
		schedulerErrorMessage: error.message,
	};
	throw new CapabilityError(
		mapSchedulerErrorCode(error.code),
		`${error.code}: ${error.message}`,
		{ cause: error },
		details,
	);
}

async function executeScheduler<Output>(operation: () => Promise<Output>, signal: AbortSignal): Promise<Output> {
	assertNotAborted(signal);
	try {
		const output = await operation();
		assertNotAborted(signal);
		return output;
	} catch (error) {
		if (signal.aborted) {
			throw new CapabilityError(CAPABILITY_ERROR_CODES.ABORTED, "Capability invocation was aborted", {
				cause: error,
			});
		}
		mapSchedulerError(error);
	}
}

export function registerDesktopSchedulerProvider(
	registry: CapabilityRegistry,
	scheduler: SchedulerCapabilityService,
): Disposable {
	return registry.registerOwner(DOMAIN_SCHEDULER_PROVIDER_OWNER, [
		bindCapability(DOMAIN_SCHEDULER_CAPABILITIES.LIST_TASKS, {
			execute: async (_input, context) =>
				executeScheduler(async () => (await scheduler.listTasks()).map(schedulerTaskForCapability), context.signal),
		}),
		bindCapability(DOMAIN_SCHEDULER_CAPABILITIES.GET_TASK, {
			execute: async ({ taskId }, context) =>
				executeScheduler(async () => schedulerTaskForCapability(await scheduler.getTask(taskId)), context.signal),
		}),
		bindCapability(DOMAIN_SCHEDULER_CAPABILITIES.LIST_HISTORY, {
			execute: async ({ taskId }, context) => executeScheduler(() => scheduler.getHistory(taskId), context.signal),
		}),
		bindCapability(DOMAIN_SCHEDULER_CAPABILITIES.CREATE_TASK, {
			execute: async ({ data }, context) =>
				executeScheduler(
					async () => schedulerTaskForCapability(await scheduler.createTask({ ...data })),
					context.signal,
				),
		}),
		bindCapability(DOMAIN_SCHEDULER_CAPABILITIES.UPDATE_TASK, {
			execute: async ({ taskId, data }, context) =>
				executeScheduler(
					async () => schedulerTaskForCapability(await scheduler.updateTask(taskId, { ...data })),
					context.signal,
				),
		}),
		bindCapability(DOMAIN_SCHEDULER_CAPABILITIES.DELETE_TASK, {
			execute: async ({ taskId }, context) => executeScheduler(() => scheduler.deleteTask(taskId), context.signal),
		}),
		bindCapability(DOMAIN_SCHEDULER_CAPABILITIES.SET_ENABLED, {
			execute: async ({ taskId, enabled }, context) =>
				executeScheduler(
					async () => schedulerTaskForCapability(await scheduler.setEnabled(taskId, enabled)),
					context.signal,
				),
		}),
		bindCapability(DOMAIN_SCHEDULER_CAPABILITIES.RUN_TASK, {
			execute: async ({ taskId }, context) => executeScheduler(() => scheduler.runNow(taskId), context.signal),
		}),
		bindCapability(DOMAIN_SCHEDULER_CAPABILITIES.ABORT_TASK, {
			execute: async ({ taskId }, context) => executeScheduler(() => scheduler.abort(taskId), context.signal),
		}),
	]);
}
