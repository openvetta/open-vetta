import { CapabilityHub } from "@vetta/capability-runtime";
import { CAPABILITY_ERROR_CODES, CapabilityError, DOMAIN_SCHEDULER_CAPABILITIES } from "@vetta-org/capability-sdk";
import { describe, expect, it, vi } from "vitest";
import type { ScheduledTask } from "../../shared/automation.js";
import { SchedulerServiceError } from "../scheduler/scheduler-error.js";
import { registerDesktopSchedulerProvider, type SchedulerCapabilityService } from "./scheduler-provider.js";

function sampleTask(overrides: Partial<ScheduledTask> = {}): ScheduledTask {
	return {
		id: "task-1",
		name: "Heartbeat",
		prompt: "Check status",
		schedule: { kind: "interval", everyMinutes: 15, startAt: 1_700_000_000_000 },
		runTarget: { mode: "new-session", projectCwd: "C:/repo" },
		enabled: true,
		createdAt: 1_700_000_000_000,
		updatedAt: 1_700_000_000_000,
		lastRunAt: null,
		lastRunStatus: null,
		...overrides,
	};
}

function service(overrides: Partial<SchedulerCapabilityService> = {}): SchedulerCapabilityService {
	return {
		listTasks: vi.fn(async () => [sampleTask()]),
		getTask: vi.fn(async () => sampleTask()),
		getHistory: vi.fn(async () => []),
		createTask: vi.fn(async () => sampleTask()),
		updateTask: vi.fn(async () => sampleTask()),
		deleteTask: vi.fn(async () => ({ status: "accepted" as const, taskId: "task-1" })),
		setEnabled: vi.fn(async () => sampleTask()),
		runNow: vi.fn(async () => ({ status: "accepted" as const, taskId: "task-1" })),
		abort: vi.fn(async () => ({ status: "accepted" as const, taskId: "task-1" })),
		...overrides,
	};
}

describe("desktop scheduler capability provider", () => {
	it("forwards interval schedule creation and strips desktop-only task fields", async () => {
		const hub = new CapabilityHub();
		const scheduler = service({
			createTask: vi.fn(async () => sampleTask({ notifyClaw: true, agentProfileId: "agent-1" })),
		});
		const registration = registerDesktopSchedulerProvider(hub.domain, scheduler);
		try {
			const result = await hub.invoke(
				DOMAIN_SCHEDULER_CAPABILITIES.CREATE_TASK,
				{
					data: {
						name: "Heartbeat",
						prompt: "Check status",
						schedule: { kind: "interval", everyMinutes: 15, startAt: 1_700_000_000_000 },
						runTarget: { mode: "new-session", projectCwd: "C:/repo" },
						enabled: true,
					},
				},
				{ signal: new AbortController().signal, traceId: "scheduler-create-interval" },
			);
			expect(result.schedule).toEqual({ kind: "interval", everyMinutes: 15, startAt: 1_700_000_000_000 });
			expect(result).not.toHaveProperty("notifyClaw");
			expect(result).not.toHaveProperty("agentProfileId");
		} finally {
			registration.dispose();
		}
	});

	it("preserves SchedulerServiceError code, message, and details in CapabilityError", async () => {
		const hub = new CapabilityHub();
		const scheduler = service({
			createTask: vi.fn(async () => {
				throw new SchedulerServiceError("SCHEDULER_SCHEDULE_INVALID", "Invalid automation schedule.");
			}),
			getTask: vi.fn(async () => {
				throw new SchedulerServiceError("SCHEDULER_TASK_NOT_FOUND", "定时任务不存在。", { taskId: "missing-1" });
			}),
			deleteTask: vi.fn(async () => {
				throw new SchedulerServiceError("SCHEDULER_TASK_RUNNING", "运行中的定时任务不能删除，请先中止。", {
					taskId: "task-1",
				});
			}),
		});
		const registration = registerDesktopSchedulerProvider(hub.domain, scheduler);
		try {
			const createError = await hub
				.invoke(
					DOMAIN_SCHEDULER_CAPABILITIES.CREATE_TASK,
					{
						data: {
							name: "Bad",
							prompt: "Run",
							schedule: { kind: "custom", cron: "invalid" },
							runTarget: { mode: "new-session", projectCwd: "C:/repo" },
							enabled: true,
						},
					},
					{ signal: new AbortController().signal, traceId: "scheduler-invalid-schedule" },
				)
				.catch((error: unknown) => error);

			expect(createError).toBeInstanceOf(CapabilityError);
			expect(createError).toMatchObject({
				code: CAPABILITY_ERROR_CODES.INVALID_INPUT,
				message: "SCHEDULER_SCHEDULE_INVALID: Invalid automation schedule.",
				details: {
					schedulerErrorCode: "SCHEDULER_SCHEDULE_INVALID",
					schedulerErrorMessage: "Invalid automation schedule.",
				},
			});

			const notFoundError = await hub
				.invoke(
					DOMAIN_SCHEDULER_CAPABILITIES.GET_TASK,
					{ taskId: "missing-1" },
					{ signal: new AbortController().signal, traceId: "scheduler-not-found" },
				)
				.catch((error: unknown) => error);

			expect(notFoundError).toBeInstanceOf(CapabilityError);
			expect(notFoundError).toMatchObject({
				code: CAPABILITY_ERROR_CODES.NOT_FOUND,
				message: "SCHEDULER_TASK_NOT_FOUND: 定时任务不存在。",
				details: {
					taskId: "missing-1",
					schedulerErrorCode: "SCHEDULER_TASK_NOT_FOUND",
					schedulerErrorMessage: "定时任务不存在。",
				},
			});

			const conflictError = await hub
				.invoke(
					DOMAIN_SCHEDULER_CAPABILITIES.DELETE_TASK,
					{ taskId: "task-1" },
					{ signal: new AbortController().signal, traceId: "scheduler-running" },
				)
				.catch((error: unknown) => error);

			expect(conflictError).toBeInstanceOf(CapabilityError);
			expect(conflictError).toMatchObject({
				code: CAPABILITY_ERROR_CODES.CONFLICT,
				message: "SCHEDULER_TASK_RUNNING: 运行中的定时任务不能删除，请先中止。",
				details: {
					taskId: "task-1",
					schedulerErrorCode: "SCHEDULER_TASK_RUNNING",
					schedulerErrorMessage: "运行中的定时任务不能删除，请先中止。",
				},
			});
		} finally {
			registration.dispose();
		}
	});
});
