import type { SubagentSnapshot, SubagentStatus } from "@vetta/runtime-subagents";

export interface CodingAgentSubagentTodoProgress {
	readonly done: number;
	readonly total: number;
}

/**
 * Coding Agent 对通用调度快照叠加的稳定产品视图。
 * 普通子代理一轮结束即退役，从不进入待命，所以这里不含 standby 及其字段。
 */
export interface CodingAgentSubagentSnapshot
	extends Omit<SubagentSnapshot, "status" | "standbyReason" | "unfinishedTurn"> {
	readonly status: Exclude<SubagentStatus, "standby">;
	readonly todoProgress?: CodingAgentSubagentTodoProgress;
}
