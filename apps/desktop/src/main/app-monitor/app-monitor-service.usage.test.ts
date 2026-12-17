import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { VETTA_HOME_ENV } from "@vetta/action-rpc";
import type { RuntimeHost, SessionEvent } from "@vetta/runtime-core";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/** Store paths are resolved at module load, so each case resets modules under its own VETTA_HOME. */
let home = "";
let previousHome: string | undefined;

beforeEach(async () => {
	previousHome = process.env[VETTA_HOME_ENV];
	home = await mkdtemp(join(tmpdir(), "vetta-usage-report-"));
	process.env[VETTA_HOME_ENV] = home;
	vi.resetModules();
});

afterEach(async () => {
	if (previousHome === undefined) delete process.env[VETTA_HOME_ENV];
	else process.env[VETTA_HOME_ENV] = previousHome;
	await rm(home, { recursive: true, force: true });
});

function createFakeRuntime(): { runtime: RuntimeHost; emit: (event: SessionEvent) => void } {
	const handlers: Array<(event: SessionEvent) => void> = [];
	const runtime = {
		subscribe: (_sessionId: string, handler: (event: SessionEvent) => void) => {
			handlers.push(handler);
			return () => undefined;
		},
	} as unknown as RuntimeHost;
	return {
		runtime,
		emit: (event) => {
			for (const handler of handlers) handler(event);
		},
	};
}

function usageEvent(
	sessionId: string,
	model: { provider: string; id: string },
	input: number,
	output: number,
): SessionEvent {
	return {
		schemaVersion: 1,
		sessionId,
		eventId: `${sessionId}-${input}`,
		timestamp: Date.now(),
		source: "agent",
		type: "usage.update",
		input,
		output,
		cacheRead: 0,
		cacheWrite: 0,
		model: { api: "messages", ...model },
		costTotal: 0,
		contextPercent: null,
		contextWindow: 0,
	} as SessionEvent;
}

describe("用量报表：会话产生用量后在设置页读到", () => {
	it("实时会话按模型汇总，已归档的旧月份只有总数时显示为未区分模型", async () => {
		const service = await import("./app-monitor-service.js");
		await service.initializeAppMonitor();
		// Written after init: first-run file migrations clear the months directory.
		await mkdir(join(home, "app-monitor", "months"), { recursive: true });
		await writeFile(
			join(home, "app-monitor", "months", "2025-03.json"),
			JSON.stringify({
				schemaVersion: 1,
				month: "2025-03",
				days: {
					"2025-03-14": {
						bucketStartUtc: Date.UTC(2025, 2, 13, 16),
						bucketEndUtc: Date.UTC(2025, 2, 14, 16),
						data: { usage: { inputTokens: 900, outputTokens: 100 } },
					},
				},
			}),
		);

		const { runtime, emit } = createFakeRuntime();
		service.monitorRuntimeSession(runtime, "s1", "interactive");
		emit(usageEvent("s1", { provider: "anthropic", id: "claude-opus" }, 120, 30));
		emit(usageEvent("s1", { provider: "anthropic", id: "claude-opus" }, 80, 20));
		emit(usageEvent("s1", { provider: "openai", id: "gpt-5" }, 10, 5));

		const report = await service.getAppMonitorUsageReport();
		await service.shutdownAppMonitor();

		const today = report.days.find((day) => day.day === report.today);
		expect(today?.bySeries["anthropic/claude-opus"]).toMatchObject({
			inputTokens: 200,
			outputTokens: 50,
			requests: 2,
		});
		expect(today?.bySeries["openai/gpt-5"]).toMatchObject({ inputTokens: 10, requests: 1 });
		expect(today?.totals).toMatchObject({ inputTokens: 210, outputTokens: 55, requests: 3 });
		expect(today?.hourlyTokens?.reduce((sum, value) => sum + value, 0)).toBe(265);

		const archived = report.days.find((day) => day.day === "2025-03-14");
		expect(archived?.totals).toMatchObject({ inputTokens: 900, outputTokens: 100 });
		expect(report.series.find((entry) => entry.kind === "unattributed")).toBeDefined();
		expect(report.days[0]?.day).toBe("2025-03-14");
	});
});

function createWorkerSource(coordinatorSessionId: string, workerSessionId: string) {
	const listeners = new Set<(event: SessionEvent) => void>();
	return {
		source: {
			coordinatorSessionId,
			workerSessionId,
			subscribe: (listener: (event: SessionEvent) => void) => {
				listeners.add(listener);
				return () => listeners.delete(listener);
			},
		},
		emit: (event: SessionEvent) => {
			for (const listener of listeners) listener(event);
		},
		listenerCount: () => listeners.size,
	};
}

function turnStart(sessionId: string): SessionEvent {
	return {
		schemaVersion: 1,
		sessionId,
		eventId: `${sessionId}-turn-${Math.random()}`,
		timestamp: Date.now(),
		source: "agent",
		type: "session.lifecycle",
		phase: "turn_start",
	} as SessionEvent;
}

describe("蜂群工蜂的用量计入协调者会话", () => {
	it("工蜂的用量进用量页、计在协调者会话名下；工蜂的回合不算用户对话", async () => {
		const service = await import("./app-monitor-service.js");
		await service.initializeAppMonitor();
		const coordinator = createFakeRuntime();
		service.monitorRuntimeSession(coordinator.runtime, "coordinator", "interactive");
		const worker = createWorkerSource("coordinator", "worker-1");
		service.monitorSwarmWorkerSession(worker.source);

		coordinator.emit(usageEvent("coordinator", { provider: "anthropic", id: "claude-opus" }, 100, 10));
		worker.emit({
			...usageEvent("worker-1", { provider: "anthropic", id: "claude-sonnet" }, 40, 4),
			costTotal: 0.5,
		} as SessionEvent);
		worker.emit(turnStart("worker-1"));

		expect(service.readMonitoredSessionUsage("coordinator")).toMatchObject({
			inputTokens: 140,
			outputTokens: 14,
			costTotal: 0.5,
			requests: 2,
		});
		expect(service.readMonitoredSessionUsage("worker-1").requests).toBe(0);
		const snapshot = service.getAppMonitorSnapshot();
		expect(snapshot.sessions.swarmWorkers).toBe(1);
		expect(snapshot.sessions.turns).toBe(0);

		const report = await service.getAppMonitorUsageReport();
		const today = report.days.find((day) => day.day === report.today);
		expect(today?.totals).toMatchObject({ inputTokens: 140, outputTokens: 14, requests: 2 });
		expect(today?.bySeries["anthropic/claude-sonnet"]).toMatchObject({ inputTokens: 40, requests: 1 });
		await service.shutdownAppMonitor();
	});

	it("同一工蜂重开句柄只算一个工蜂、不重复计用量；释放或协调者关闭后不再计入", async () => {
		const service = await import("./app-monitor-service.js");
		await service.initializeAppMonitor();
		const coordinator = createFakeRuntime();
		service.monitorRuntimeSession(coordinator.runtime, "coordinator", "interactive");

		const first = createWorkerSource("coordinator", "worker-1");
		service.monitorSwarmWorkerSession(first.source);
		const reopened = createWorkerSource("coordinator", "worker-1");
		const release = service.monitorSwarmWorkerSession(reopened.source);
		expect(first.listenerCount()).toBe(0);
		reopened.emit(usageEvent("worker-1", { provider: "openai", id: "gpt-5" }, 10, 1));
		expect(service.getAppMonitorSnapshot().sessions.swarmWorkers).toBe(1);
		expect(service.readMonitoredSessionUsage("coordinator").requests).toBe(1);

		release();
		reopened.emit(usageEvent("worker-1", { provider: "openai", id: "gpt-5" }, 10, 1));
		expect(service.readMonitoredSessionUsage("coordinator").requests).toBe(1);

		const second = createWorkerSource("coordinator", "worker-2");
		service.monitorSwarmWorkerSession(second.source);
		service.stopMonitoringRuntimeSession("coordinator");
		expect(second.listenerCount()).toBe(0);
		expect(service.readMonitoredSessionUsage("coordinator").requests).toBe(0);
		expect(service.getAppMonitorSnapshot().sessions.swarmWorkers).toBe(2);
		await service.shutdownAppMonitor();
	});
});
