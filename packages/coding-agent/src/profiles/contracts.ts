import type { ConversationScenario } from "../public-api/sdk/sdk-scenario-contract.js";

/** Coding Agent 产品场景；用于产品能力激活与宿主展示，不属于通用 Runtime。 */
export type { ConversationScenario } from "../public-api/sdk/sdk-scenario-contract.js";

export const ALL_SCENARIOS: readonly ConversationScenario[] = [
	"im-claw",
	"conversation",
	"project",
	"batch",
	"automation",
	"kb-processing",
	"cli",
];

export const DEFAULT_SCENARIO: ConversationScenario = "cli";

export function isConversationScenario(value: unknown): value is ConversationScenario {
	return typeof value === "string" && ALL_SCENARIOS.includes(value as ConversationScenario);
}

/** Root Coding Agent 是否启用委派能力的产品策略。 */
export function shouldEnableCodingAgentSubagents(scenario: ConversationScenario): boolean {
	return scenario === "conversation" || scenario === "project" || scenario === "cli";
}

/**
 * Swarm settings a desktop session was opened with (docs/swarm/contracts.md「设置项」).
 * Present only when the user turned the swarm experiment on; the host fixes the bounds.
 */
export interface SwarmSessionSettings {
	/** Workers running a model at once; queued and standby workers do not count. */
	readonly maxActiveWorkers: number;
	/** Workers one swarm may ever start, retired ones included. */
	readonly maxWorkersPerSwarm: number;
	/** Spend in USD that pauses the swarm; null when the user set none. */
	readonly costPauseLimit: number | null;
	/** Flags that mark an external CLI call as dangerous; only applies in full-access mode. */
	readonly dangerousCommandFlags: readonly string[];
	/**
	 * Paths workers' sandboxed commands may read but not write, such as a tool's login directory;
	 * those under the home also show under the sandbox's home. Empty or absent: none.
	 */
	readonly sandboxReadOnlyPaths?: readonly string[];
	/**
	 * "provider/id" workers run on when the coordinator names no model. Absent, null, or no longer
	 * available: they run on the coordinator's model.
	 */
	readonly workerDefaultModel?: string | null;
}

/**
 * Whether a root session gets the swarm: desktop conversations and projects with the
 * experiment on. Unattended and CLI scenarios never do (core-model.md「可用场景」).
 */
export function shouldEnableCodingAgentSwarm(
	scenario: ConversationScenario,
	settings: SwarmSessionSettings | undefined,
): boolean {
	return settings !== undefined && (scenario === "conversation" || scenario === "project");
}

export type ToolCapability = "knowledge" | "bg-tasks" | "host:ask";

export type ToolCategory =
	| "core"
	| "doc"
	| "kb-write"
	| "kb-read"
	| "agent-control"
	| "media"
	| "im"
	| "memory"
	| "external";

export interface ToolActivationMetadata {
	readonly name: string;
	/** 会话场景白名单（fail-closed）：缺省或空数组 = 不激活。 */
	readonly scope_use?: readonly string[];
	/** 必需的 Session capability（fail-closed）：任一缺失即不激活。 */
	readonly requires?: readonly string[];
}
