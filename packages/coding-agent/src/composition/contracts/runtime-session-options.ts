import type { Message } from "@vetta/ai";
import type { SessionConfig, SessionExecutionMode } from "@vetta/runtime-core";
import type { SessionExtensionFunctionSource } from "@vetta/runtime-core/session-extensions";
import {
	type AgentConfigurationSelection,
	parseAgentConfigurationSelection,
} from "../../agent-configuration/configuration-schema.js";
import type { CodingAgentKnowledgeWriteOperations } from "../../features/knowledge/contracts.js";
import type { CodingAgentToolInterceptor } from "../../interception/tool/contracts.js";
import type {
	AgentPluginContinuationInvoker,
	AgentPluginRuntimeConfig,
	AgentPluginSystemPromptInvoker,
	AgentPluginToolInvoker,
	AgentPluginTurnHandlerLeaseProvider,
} from "../../model-context/plugin-runtime.js";
import { type ConversationScenario, isConversationScenario, type SwarmSessionSettings } from "../../profiles/index.js";
import type {
	CodingAgentPinnedModelContextBinder,
	CodingAgentRuntimeToolRegistration,
	CodingAgentSessionToolRegistration,
} from "../../runtime-contracts/index.js";
import type { CodingAgentSandboxScope } from "./session-execution-environment.js";

export type CodingAgentInitialTodoLockSource = "scene";

export interface CodingAgentRuntimeSessionOptions {
	readonly sessionId: string;
	readonly scenario?: ConversationScenario;
	readonly cwd?: string;
	readonly model?: NonNullable<SessionConfig["model"]>;
	readonly thinkingLevel?: NonNullable<SessionConfig["thinkingLevel"]>;
	readonly agentMode?: string;
	readonly agentConfiguration?: AgentConfigurationSelection;
	readonly executionMode?: SessionExecutionMode;
	readonly env?: Readonly<Record<string, string>>;
	readonly enableBackgroundTasks?: boolean;
	/** `append`: a finished background command only adds its notice; the session's scheduler wakes it. */
	readonly backgroundNotifications?: "continue" | "append";
	readonly includeAgentSkills?: boolean;
	/**
	 * Swarm settings fixed when the host opened this session; undefined while the experiment is off.
	 * Only desktop conversations and projects act on it (`shouldEnableCodingAgentSwarm`).
	 */
	readonly swarm?: SwarmSessionSettings;
	/** Disable Runtime-host retries when an outer durable task scheduler owns retry policy. */
	readonly automaticRetry?: boolean;
	readonly agentPlugins?: AgentPluginRuntimeConfig;
	readonly invokePluginTool?: AgentPluginToolInvoker;
	readonly invokePluginContinuation?: AgentPluginContinuationInvoker;
	readonly invokePluginSystemPrompt?: AgentPluginSystemPromptInvoker;
	readonly pluginTurnHandlerLeaseProvider?: AgentPluginTurnHandlerLeaseProvider;
	/** Session 私有的 typed function 来源；优先于 Composition 默认来源。 */
	readonly sessionExtensionFunctions?: SessionExtensionFunctionSource;
	readonly sandboxHostPath?: string;
	readonly linuxBubblewrapPath?: string;
	readonly macosSandboxExecPath?: string;
	readonly parentSessionPath?: string;
	readonly parentEntryId?: string;
	readonly memoryMode?: boolean;
	readonly memoryFile?: string;
	readonly memoryCharLimit?: number;
	/** 子 Session 内部 Profile 使用；根宿主无需设置。 */
	readonly systemPromptAddon?: string;
	/** Host-owned system instructions shared byte-for-byte before a cache boundary. */
	readonly systemPromptCachePrefixAddon?: string;
	/** Host-owned trusted instructions that must remain outside the shared cache prefix. */
	readonly systemPromptVolatileAddon?: string;
	/** Host-owned immutable model prefix captured once per Turn. */
	readonly bindPinnedModelContext?: CodingAgentPinnedModelContextBinder;
	/** Provider cache partition independent from this isolated Session identity. */
	readonly promptCacheKey?: string;
	/** 子 Session 的父分支只读快照。 */
	readonly forkContextMessages?: readonly Message[];
	/** 新 Session 的初始 Todo。 */
	readonly initialTodos?: readonly string[];
	/** 新建子 Session 时继承的父 Session 已加载工具；恢复时只回放子 Session 自己的记录。 */
	readonly initialToolActivations?: CodingAgentInitialToolActivations;
	/** 产品组合创建初始 Todo 后施加的锁；不会暴露可写 TodoStore 给宿主。 */
	readonly initialTodoLockSource?: CodingAgentInitialTodoLockSource;
	/** 产品会话自己的 Knowledge Writer；普通会话继续使用 Composition 默认实现。 */
	readonly knowledgePageWriter?: CodingAgentKnowledgeWriteOperations;
	/** Tools this session never offers the model, whatever its activation inherits (swarm workers). */
	readonly deniedToolNames?: readonly string[];
	/** The opener's own check on every tool call, run with the permission gates before any hook (swarm workers). */
	readonly toolInterceptor?: CodingAgentToolInterceptor;
	/** Narrows this session's OS sandbox; only acts in sandbox mode (swarm workers). */
	readonly sandboxScope?: CodingAgentSandboxScope;
	/** 由产品宿主校验并适配的 Session 私有工具；同名定义覆盖进程级 Extension 工具。 */
	readonly sessionTools?: readonly CodingAgentSessionToolRegistration[];
	/** 仅由产品宿主为单个 Session 注入的中立 Runtime Tool 注册。 */
	readonly sessionRuntimeTools?: readonly CodingAgentRuntimeToolRegistration[];
}

export interface CodingAgentInitialToolActivations {
	readonly parentSessionId: string;
	readonly toolNames: readonly string[];
}

/** RuntimeHost 创建前可用的 Coding Agent 产品配置；Session id 可由后端按路径解析。 */
export type CodingAgentRuntimeSessionConfiguration = Omit<CodingAgentRuntimeSessionOptions, "sessionId"> & {
	readonly sessionId?: string;
};

/** Coding Agent Definition 边界的 Session payload 校验。 */
export function requireCodingAgentRuntimeSessionOptions(value: unknown): CodingAgentRuntimeSessionOptions {
	const configuration = parseCodingAgentRuntimeSessionConfiguration(value);
	const sessionId = requireNonEmptyString(configuration.sessionId, "sessionId");
	return { ...configuration, sessionId };
}

/** 平台组合在 Runtime 解析持久化身份前校验产品配置。 */
export function parseCodingAgentRuntimeSessionConfiguration(value: unknown): CodingAgentRuntimeSessionConfiguration {
	if (!isRecord(value)) {
		throw new Error("Coding Agent Runtime Session requires an object configuration");
	}
	if (value.sessionId !== undefined) requireNonEmptyString(value.sessionId, "sessionId");
	const agentConfiguration =
		value.agentConfiguration === undefined ? undefined : parseAgentConfigurationSelection(value.agentConfiguration);
	assertOptionalStringFields(value, [
		"cwd",
		"scenario",
		"thinkingLevel",
		"agentMode",
		"executionMode",
		"backgroundNotifications",
		"sandboxHostPath",
		"linuxBubblewrapPath",
		"macosSandboxExecPath",
		"parentSessionPath",
		"parentEntryId",
		"memoryFile",
		"systemPromptAddon",
		"systemPromptCachePrefixAddon",
		"systemPromptVolatileAddon",
		"promptCacheKey",
		"initialTodoLockSource",
	]);
	if (value.scenario !== undefined && !isConversationScenario(value.scenario)) {
		throw new Error("Coding Agent Runtime Session field scenario is invalid");
	}
	if (
		value.backgroundNotifications !== undefined &&
		value.backgroundNotifications !== "continue" &&
		value.backgroundNotifications !== "append"
	) {
		throw new Error('Coding Agent Runtime Session field backgroundNotifications must be "continue" or "append"');
	}
	assertOptionalBooleanFields(value, ["automaticRetry", "enableBackgroundTasks", "includeAgentSkills", "memoryMode"]);
	assertOptionalNumberFields(value, ["memoryCharLimit"]);
	assertOptionalArrayFields(value, ["forkContextMessages", "initialTodos", "sessionTools", "sessionRuntimeTools"]);
	assertOptionalFunctionFields(value, [
		"invokePluginTool",
		"invokePluginContinuation",
		"invokePluginSystemPrompt",
		"bindPinnedModelContext",
	]);
	assertOptionalRecordFields(value, [
		"model",
		"agentPlugins",
		"pluginTurnHandlerLeaseProvider",
		"sessionExtensionFunctions",
		"knowledgePageWriter",
		"toolInterceptor",
		"sandboxScope",
	]);
	if (value.swarm !== undefined) assertSwarmSessionSettings(value.swarm);
	if (
		value.deniedToolNames !== undefined &&
		(!Array.isArray(value.deniedToolNames) || value.deniedToolNames.some((name) => typeof name !== "string"))
	) {
		throw new Error("Coding Agent Runtime Session field deniedToolNames must be an array of tool names");
	}
	if (value.initialToolActivations !== undefined) {
		const initial = value.initialToolActivations;
		if (
			!isRecord(initial) ||
			typeof initial.parentSessionId !== "string" ||
			!Array.isArray(initial.toolNames) ||
			initial.toolNames.some((name) => typeof name !== "string")
		) {
			throw new Error(
				"Coding Agent Runtime Session field initialToolActivations must hold a parentSessionId and tool names",
			);
		}
	}
	if (value.env !== undefined) {
		if (!isRecord(value.env) || Object.values(value.env).some((item) => typeof item !== "string")) {
			throw new Error("Coding Agent Runtime Session field env must contain only string values");
		}
	}
	return { ...value, ...(agentConfiguration ? { agentConfiguration } : {}) } as CodingAgentRuntimeSessionConfiguration;
}

function assertSwarmSessionSettings(value: unknown): void {
	const isCount = (field: unknown) => typeof field === "number" && Number.isInteger(field) && field >= 1;
	if (
		!isRecord(value) ||
		!isCount(value.maxActiveWorkers) ||
		!isCount(value.maxWorkersPerSwarm) ||
		!(value.costPauseLimit === null || (typeof value.costPauseLimit === "number" && value.costPauseLimit > 0)) ||
		!Array.isArray(value.dangerousCommandFlags) ||
		value.dangerousCommandFlags.some((flag) => typeof flag !== "string") ||
		(value.sandboxReadOnlyPaths !== undefined &&
			(!Array.isArray(value.sandboxReadOnlyPaths) ||
				value.sandboxReadOnlyPaths.some((path) => typeof path !== "string"))) ||
		!(
			value.workerDefaultModel === undefined ||
			value.workerDefaultModel === null ||
			typeof value.workerDefaultModel === "string"
		)
	) {
		throw new Error(
			"Coding Agent Runtime Session field swarm must hold positive worker limits, a positive or null cost limit, string flags, string paths and a string or null default worker model",
		);
	}
}

function isRecord(value: unknown): value is Record<string, unknown> {
	return typeof value === "object" && value !== null && !Array.isArray(value);
}

function requireNonEmptyString(value: unknown, field: string): string {
	if (typeof value !== "string" || value.trim() !== value || value.length === 0) {
		throw new Error(`Coding Agent Runtime Session field ${field} must be a non-empty trimmed string`);
	}
	return value;
}

function assertOptionalStringFields(value: Record<string, unknown>, fields: readonly string[]): void {
	for (const field of fields) {
		if (value[field] !== undefined && typeof value[field] !== "string") {
			throw new Error(`Coding Agent Runtime Session field ${field} must be a string`);
		}
	}
}

function assertOptionalBooleanFields(value: Record<string, unknown>, fields: readonly string[]): void {
	for (const field of fields) {
		if (value[field] !== undefined && typeof value[field] !== "boolean") {
			throw new Error(`Coding Agent Runtime Session field ${field} must be a boolean`);
		}
	}
}

function assertOptionalNumberFields(value: Record<string, unknown>, fields: readonly string[]): void {
	for (const field of fields) {
		if (value[field] !== undefined && typeof value[field] !== "number") {
			throw new Error(`Coding Agent Runtime Session field ${field} must be a number`);
		}
	}
}

function assertOptionalArrayFields(value: Record<string, unknown>, fields: readonly string[]): void {
	for (const field of fields) {
		if (value[field] !== undefined && !Array.isArray(value[field])) {
			throw new Error(`Coding Agent Runtime Session field ${field} must be an array`);
		}
	}
}

function assertOptionalFunctionFields(value: Record<string, unknown>, fields: readonly string[]): void {
	for (const field of fields) {
		if (value[field] !== undefined && typeof value[field] !== "function") {
			throw new Error(`Coding Agent Runtime Session field ${field} must be a function`);
		}
	}
}

function assertOptionalRecordFields(value: Record<string, unknown>, fields: readonly string[]): void {
	for (const field of fields) {
		if (value[field] !== undefined && !isRecord(value[field])) {
			throw new Error(`Coding Agent Runtime Session field ${field} must be an object`);
		}
	}
}
