import { classifyPlanModeCommand } from "./plan-mode-command-policy.js";

export const CODING_AGENT_EXIT_PLAN_MODE_TOOL_NAME = "exit_plan_mode";

export type PlanModeToolVerdict = { readonly allowed: true } | { readonly allowed: false; readonly reason: string };

const ALLOWED: PlanModeToolVerdict = Object.freeze({ allowed: true });

/**
 * Plan 模式下无条件可用的工具：只读取工作区、只与用户或会话内状态交互。
 *
 * 白名单而非黑名单：MCP、插件与扩展工具的副作用宿主无从判定（MCP 的 readOnlyHint 只是服务端
 * 自述），默认全部不可见。新增内置只读工具时须显式登记到这里。
 */
const READ_ONLY_TOOL_NAMES: ReadonlySet<string> = new Set([
	"read",
	"grep",
	"glob",
	"find",
	"ls",
	"dir_tree",
	"current_time",
	"progress",
	"todo",
	"invoke_skill",
	"ask_user_question",
	"kb_filter_by_tags",
	"kb_list_available_tags",
	"task_output",
	"list_agents",
	"wait_agent",
	"interrupt_agent",
	// Loading a deferred tool changes no schema the model is offered; the loaded tool is gated on its own.
	"tool_search",
	// Its nested calls go through the same gate one by one, so the script cannot write anything this mode blocks.
	"codemode",
	CODING_AGENT_EXIT_PLAN_MODE_TOOL_NAME,
]);

/**
 * The Web Access plugin's two tools; they only read public pages. Other plugin tools stay out because the host
 * cannot tell what they change. Read-only swarm workers get these two: research is their job, and they
 * have no other way online (`curl` is not a read-only command).
 */
export const WEB_READ_TOOL_NAMES: readonly string[] = ["web_search", "web_fetch"];

/** 同一个工具既能读又能写：保留在工具面上，由调用参数决定是否放行。 */
const COMMAND_TOOL_NAMES: ReadonlySet<string> = new Set(["bash", "shell"]);
const SPAWN_AGENT_TOOL_NAME = "spawn_agent";
const READ_ONLY_SUBAGENT_TYPE = "explorer";

/**
 * 只读闸门的使用者。「只读」只维护上面这一份清单与命令白名单，各 profile 只声明与之不同的部分。
 */
export type ReadOnlyToolProfile = "plan" | "swarm-coordinator" | "swarm-reader";

interface ReadOnlyProfileRules {
	readonly readOnlyTools: ReadonlySet<string>;
	/** Tools the profile itself introduces; always visible and allowed while it is active. */
	readonly ownsTool?: (toolName: string) => boolean;
	/** Read-only `spawn_agent` (explorer only) stays available. */
	readonly allowsExplorerSpawn: boolean;
	/** Visible even when the agent configuration filters it out: the only way out of the profile. */
	readonly exitTool?: string;
	readonly denyReason: (toolName: string, reason: string) => string;
}

const READ_ONLY_PROFILES: Readonly<Record<ReadOnlyToolProfile, ReadOnlyProfileRules>> = {
	plan: {
		readOnlyTools: READ_ONLY_TOOL_NAMES,
		allowsExplorerSpawn: true,
		exitTool: CODING_AGENT_EXIT_PLAN_MODE_TOOL_NAME,
		denyReason: (toolName, reason) =>
			`Plan mode is active, so ${toolName} was blocked: ${reason}. ` +
			`Keep researching with read-only tools, then call ${CODING_AGENT_EXIT_PLAN_MODE_TOOL_NAME} ` +
			"to submit your plan for the user's approval. Do not try to work around this restriction.",
	},
	// 协调者只委派给蜂群：子代理与 Plan 的出口都不属于它，蜂群工具则始终可用。
	"swarm-coordinator": {
		readOnlyTools: withoutTools(READ_ONLY_TOOL_NAMES, [
			CODING_AGENT_EXIT_PLAN_MODE_TOOL_NAME,
			"list_agents",
			"wait_agent",
			"interrupt_agent",
		]),
		ownsTool: (toolName) => toolName.startsWith("swarm_") || toolName.startsWith("board_"),
		allowsExplorerSpawn: false,
		denyReason: (toolName, reason) =>
			`A swarm is running and you are its coordinator, so ${toolName} was blocked: ${reason}. ` +
			"Read and plan yourself; hand file changes, commands with side effects and MCP tools to a worker " +
			"through the swarm tools. Do not try to work around this restriction.",
	},
	// Read-only swarm workers and verifiers: the same read-only rules, plus the web and their board tools.
	"swarm-reader": {
		readOnlyTools: new Set([
			...withoutTools(READ_ONLY_TOOL_NAMES, [
				CODING_AGENT_EXIT_PLAN_MODE_TOOL_NAME,
				"ask_user_question",
				"list_agents",
				"wait_agent",
				"interrupt_agent",
			]),
			...WEB_READ_TOOL_NAMES,
		]),
		ownsTool: (toolName) => toolName.startsWith("board_"),
		allowsExplorerSpawn: false,
		denyReason: (toolName, reason) =>
			`You are a read-only swarm worker, so ${toolName} was blocked: ${reason}. ` +
			"Read, search and run read-only commands only. If something must change, say so in your reply or " +
			"post it to the worker or coordinator that owns it. Do not try to work around this restriction.",
	},
};

function withoutTools(tools: ReadonlySet<string>, removed: readonly string[]): ReadonlySet<string> {
	return new Set([...tools].filter((toolName) => !removed.includes(toolName)));
}

/** 工具面（schema）闸门：只读 profile 生效时该工具是否出现在模型的工具数组里。 */
export function isToolVisibleInPlanMode(toolName: string, profile: ReadOnlyToolProfile = "plan"): boolean {
	const rules = READ_ONLY_PROFILES[profile];
	return (
		rules.readOnlyTools.has(toolName) ||
		rules.ownsTool?.(toolName) === true ||
		COMMAND_TOOL_NAMES.has(toolName) ||
		(rules.allowsExplorerSpawn && toolName === SPAWN_AGENT_TOOL_NAME)
	);
}

/**
 * 把只读闸门叠加到既有的工具选择之上。Plan 的 `exit_plan_mode` 不受 Agent 配置的工具白名单约束：
 * 它是离开只读态的唯一出口，被配置筛掉会让会话卡死在 Plan 模式。
 */
export function composePlanModeToolSelection(
	isPlanActive: () => boolean,
	base: (toolName: string) => boolean,
	profile: ReadOnlyToolProfile = "plan",
): (toolName: string) => boolean {
	const rules = READ_ONLY_PROFILES[profile];
	return (toolName) => {
		if (!isPlanActive()) return base(toolName);
		if (toolName === rules.exitTool) return true;
		return isToolVisibleInPlanMode(toolName, profile) && base(toolName);
	};
}

/**
 * 执行闸门：工具面闸门之后的第二道防线，同时裁决「看参数才知道读写」的工具。
 * 即使工具面因竞态或宿主缺陷漏出了写工具，调用也会在这里被拒绝。
 */
export function evaluatePlanModeToolCall(
	toolName: string,
	input: Readonly<Record<string, unknown>>,
	profile: ReadOnlyToolProfile = "plan",
): PlanModeToolVerdict {
	const rules = READ_ONLY_PROFILES[profile];
	const deny = (reason: string): PlanModeToolVerdict => ({
		allowed: false,
		reason: rules.denyReason(toolName, reason),
	});
	if (rules.readOnlyTools.has(toolName) || rules.ownsTool?.(toolName) === true) return ALLOWED;
	if (COMMAND_TOOL_NAMES.has(toolName)) {
		if (input.run_in_background === true) return deny("background commands are not allowed");
		const verdict = classifyPlanModeCommand(typeof input.command === "string" ? input.command : "");
		return verdict.allowed ? ALLOWED : deny(verdict.reason);
	}
	if (rules.allowsExplorerSpawn && toolName === SPAWN_AGENT_TOOL_NAME) {
		return input.agent_type === READ_ONLY_SUBAGENT_TYPE
			? ALLOWED
			: deny(`only the read-only "${READ_ONLY_SUBAGENT_TYPE}" subagent type is allowed`);
	}
	return deny("it can change files or external state");
}
