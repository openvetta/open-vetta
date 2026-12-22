import type { BackgroundCommandService, BackgroundCommandSnapshot } from "@vetta/runtime-tools";
import type { CodingAgentSubagentSnapshot } from "../../runtime-contracts/index.js";

export interface CodingAgentSubagentWorkRuntime {
	clearFinished(): number;
	list(): readonly CodingAgentSubagentSnapshot[];
	interrupt(target: string): CodingAgentSubagentSnapshot | undefined;
	interruptAll(): readonly CodingAgentSubagentSnapshot[];
}

/** A session's swarm, which the stop button pauses instead of tearing down. */
export interface CodingAgentSwarmWorkRuntime {
	/** Pauses a running swarm; returns how many workers stopped, or 0 when there was nothing to pause. */
	pause(): number;
}

export interface CodingAgentBackgroundWorkRuntime {
	clearFinished(): number;
	clearFinishedTasks(): number;
	clearFinishedSubagents(): number;
	killTask(taskId: string): boolean;
	readTasks(): readonly BackgroundCommandSnapshot[];
	readTaskOutput?(taskId: string): string;
	readSubagents(): readonly CodingAgentSubagentSnapshot[];
	interruptSubagent(target: string): CodingAgentSubagentSnapshot | undefined;
	/**
	 * Unconditional stop: every live subagent and every running background command. A running swarm
	 * pauses instead: its workers stop where they are and keep their changes.
	 */
	stopAllWork(): number;
}

/** Runtime BackgroundCommandService 到宿主工作面板合同的无状态投影。 */
export class CodingAgentBackgroundWorkController implements CodingAgentBackgroundWorkRuntime {
	constructor(
		private readonly backgroundService: BackgroundCommandService,
		private readonly subagents?: CodingAgentSubagentWorkRuntime,
		private readonly swarm?: CodingAgentSwarmWorkRuntime,
	) {}

	clearFinished(): number {
		return this.backgroundService.clearFinished() + (this.subagents?.clearFinished() ?? 0);
	}

	clearFinishedTasks(): number {
		return this.backgroundService.clearFinished();
	}

	clearFinishedSubagents(): number {
		return this.subagents?.clearFinished() ?? 0;
	}

	killTask(taskId: string): boolean {
		return this.backgroundService.stop(taskId, "caller");
	}

	readTasks(): readonly BackgroundCommandSnapshot[] {
		return this.backgroundService.list().map((task) => ({ ...task }));
	}

	readTaskOutput(taskId: string): string {
		return this.backgroundService.readOutput(taskId, { fromStart: true, advanceCursor: false });
	}

	readSubagents(): readonly CodingAgentSubagentSnapshot[] {
		return this.subagents?.list().map((subagent) => ({ ...subagent, usage: { ...subagent.usage } })) ?? [];
	}

	interruptSubagent(target: string): CodingAgentSubagentSnapshot | undefined {
		return this.subagents?.interrupt(target);
	}

	stopAllWork(): number {
		const paused = this.swarm?.pause() ?? 0;
		const interrupted = this.subagents?.interruptAll().length ?? 0;
		const killed = this.backgroundService
			.list()
			.filter((task) => task.status === "running")
			.filter((task) => this.backgroundService.stop(task.id, "caller")).length;
		return paused + interrupted + killed;
	}
}
