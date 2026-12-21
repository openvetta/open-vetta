import { existsSync } from "node:fs";
import { VETTA_CLI_GUIDANCE } from "@vetta/coding-agent/cli-guidance";
import { createCodingAgentRuntimeSessionSelection } from "@vetta/coding-agent/composition";
import type {
	AgentConfigurationSelection,
	ConversationScenario,
	SwarmSessionSettings,
} from "@vetta/coding-agent/profile";
import type {
	CodingAgentPinnedModelContextBinder,
	CodingAgentRuntimeToolRegistration,
} from "@vetta/coding-agent/runtime";
import type { SessionConfig } from "@vetta/runtime-core";
import { normalizeSwarmSettings } from "../../shared/swarm-settings.js";
import { WORKTREE_REMOVED_ERROR } from "../../shared/worktrees-ipc.js";
import { DEFAULT_AGENT_MODE } from "../agent-modes/index.js";
import { allowProjectRoot, readDesktopConfig } from "../ipc/fs.js";
import { resolveWorktreeSessionCwd } from "../worktrees/worktree-service.js";
import { projectCwdForWorktreeSession } from "../worktrees/worktree-state.js";
import { type DesktopAgentMode, LEGACY_SESSION_AGENT_MODE, readSessionAgentMode } from "./session-agent-mode-store.js";
import {
	ensureConversationSubCwd,
	ensureSessionWorkingCwd,
	readSessionCwdFromHeader,
	resolveSessionDirForCwd,
} from "./session-paths.js";
import { readSessionSwarm } from "./session-swarm-store.js";

/** automation：定时自动化在无人值守时发起的会话/轮次（ADR-0127）。 */
export type DesktopConversationSource = "interactive" | "debug" | "automation";
export type DesktopSessionKind = "conversation" | "other";

/** Desktop 的 Coding Agent 产品输入；产品字段不会进入 Runtime Core 的 SessionConfig。 */
export interface DesktopCodingAgentSessionConfig extends SessionConfig {
	readonly scenario?: ConversationScenario;
	readonly agentMode?: DesktopAgentMode;
	/**
	 * 本会话绑定的 Agent Profile 身份（新建时由渲染层传入）。这里只是身份：
	 * 人格与能力白名单由 desktop-conversation-service 查表折算成 agentConfiguration
	 * 与 systemPromptVolatileAddon 后再进来，渲染层无从自述能力。
	 */
	readonly agentProfileId?: string;
	/**
	 * 新会话在这个 worktree 里运行（ADR-0172）。会话记录仍按 `cwd`（项目目录）存，运行目录是
	 * worktree 里与项目对应的那个目录；主进程先确认它是项目所在仓库的 worktree。恢复会话时忽略，
	 * 运行目录从会话文件头读回。
	 */
	readonly worktreePath?: string;
	readonly appendSystemPrompt?: string;
	readonly systemPromptCachePrefixAddon?: string;
	readonly systemPromptVolatileAddon?: string;
	readonly enableBackgroundTasks?: boolean;
	readonly includeAgentSkills?: boolean;
	readonly automaticRetry?: boolean;
	readonly agentConfiguration?: AgentConfigurationSelection;
	readonly sessionRuntimeTools?: readonly CodingAgentRuntimeToolRegistration[];
	readonly bindPinnedModelContext?: CodingAgentPinnedModelContextBinder;
	readonly promptCacheKey?: string;
	/**
	 * A user conversation that may run a swarm. A new one follows `experimental.swarm` (on unless the user
	 * turned it off); a resumed one keeps what it was created with (session-swarm-store), so the switch
	 * only reaches new sessions. Other callers (automation, internal ledgers) leave it unset and never get the swarm.
	 */
	readonly offerSwarm?: boolean;
}

export interface ResolvedDesktopSessionConfig {
	config: SessionConfig;
	cwd: string;
	scenario: ConversationScenario;
	includeAgentSkills: boolean;
	/** 本会话固化的工作模式；创建后由调用方落盘，会话内不可变。 */
	agentMode: DesktopAgentMode;
	/** Swarm settings for this session; set means the caller records it after creation (recordSessionSwarm). */
	swarm: SwarmSessionSettings | undefined;
}

/**
 * 工作模式的唯一来源：
 * - 新建会话优先取调用方显式指定的模式（如自动化固定 work），否则取 desktop-config 的
 *   defaultAgentMode（新会话默认值）；
 * - 恢复已有会话取该会话创建时固化的记录，缺记录时回落常量，绝不回落当前默认值，
 *   否则改默认值会连带改写历史会话的模式。
 */
async function resolveSessionAgentMode(
	existingSessionPath: string | undefined,
	defaultAgentMode: DesktopAgentMode,
): Promise<DesktopAgentMode> {
	if (!existingSessionPath) return defaultAgentMode;
	return (await readSessionAgentMode(existingSessionPath)) ?? LEGACY_SESSION_AGENT_MODE;
}

async function resolveSessionSwarm(
	config: DesktopCodingAgentSessionConfig | undefined,
	desktopConfig: Awaited<ReturnType<typeof readDesktopConfig>>,
): Promise<SwarmSessionSettings | undefined> {
	if (config?.offerSwarm !== true) return undefined;
	const enabled = config.sessionPath
		? await readSessionSwarm(config.sessionPath)
		: desktopConfig.experimental?.swarm !== false;
	return enabled ? normalizeSwarmSettings(desktopConfig.swarm) : undefined;
}

export async function resolveDesktopSessionConfig(
	config: DesktopCodingAgentSessionConfig | undefined,
	kind: DesktopSessionKind,
	source: DesktopConversationSource,
): Promise<ResolvedDesktopSessionConfig> {
	const requestedCwd = config?.cwd ?? process.cwd();
	allowProjectRoot(requestedCwd);
	const injectedSessionDir = config?.sessionDir ?? resolveSessionDirForCwd(requestedCwd);
	const cwdFromExistingHeader = config?.sessionPath ? await readSessionCwdFromHeader(config.sessionPath) : undefined;
	// 运行目录是一个已删除的 worktree：不能像别的目录那样 mkdir 出一个空目录接着跑。报错由界面认出来，
	// 回到项目并说明原因。
	if (
		cwdFromExistingHeader &&
		!existsSync(cwdFromExistingHeader) &&
		projectCwdForWorktreeSession(cwdFromExistingHeader)
	) {
		throw new Error(`${WORKTREE_REMOVED_ERROR}${cwdFromExistingHeader}`);
	}
	const worktreeCwd =
		!cwdFromExistingHeader && config?.worktreePath
			? await resolveWorktreeSessionCwd(requestedCwd, config.worktreePath)
			: undefined;
	const effectiveCwd =
		cwdFromExistingHeader ?? worktreeCwd ?? (await ensureConversationSubCwd(requestedCwd)) ?? requestedCwd;
	await ensureSessionWorkingCwd(effectiveCwd);
	if (effectiveCwd !== requestedCwd) {
		allowProjectRoot(effectiveCwd);
	}

	const isConversation = kind === "conversation";
	const scenario: ConversationScenario = config?.scenario ?? (isConversation ? "conversation" : "project");
	const desktopConfig = await readDesktopConfig();
	const enableBackgroundTasks = source === "interactive" && scenario !== "batch";
	const includeAgentSkills = config?.includeAgentSkills ?? desktopConfig.experimental?.agentSkills !== false;
	const appendSystemPrompt = isConversation
		? config?.appendSystemPrompt
			? `${config.appendSystemPrompt}\n\n${VETTA_CLI_GUIDANCE}`
			: VETTA_CLI_GUIDANCE
		: config?.appendSystemPrompt;
	const agentMode = await resolveSessionAgentMode(
		config?.sessionPath,
		config?.agentMode ?? desktopConfig.defaultAgentMode ?? DEFAULT_AGENT_MODE,
	);
	const swarm = await resolveSessionSwarm(config, desktopConfig);
	const {
		scenario: _scenario,
		agentMode: _agentMode,
		agentProfileId: _agentProfileId,
		worktreePath: _worktreePath,
		appendSystemPrompt: _appendSystemPrompt,
		systemPromptCachePrefixAddon: _systemPromptCachePrefixAddon,
		systemPromptVolatileAddon: _systemPromptVolatileAddon,
		enableBackgroundTasks: _enableBackgroundTasks,
		includeAgentSkills: _includeAgentSkills,
		automaticRetry: _automaticRetry,
		bindPinnedModelContext: _bindPinnedModelContext,
		promptCacheKey: _promptCacheKey,
		agentConfiguration: _agentConfiguration,
		sessionRuntimeTools: _sessionRuntimeTools,
		offerSwarm: _offerSwarm,
		...runtimeConfig
	} = config ?? {};
	return {
		config: {
			...runtimeConfig,
			agent: createCodingAgentRuntimeSessionSelection(
				{
					sessionId: config?.sessionId,
					scenario,
					agentMode,
					systemPromptAddon: appendSystemPrompt,
					systemPromptCachePrefixAddon: config?.systemPromptCachePrefixAddon,
					systemPromptVolatileAddon: config?.systemPromptVolatileAddon,
					enableBackgroundTasks,
					includeAgentSkills,
					...(swarm ? { swarm } : {}),
					automaticRetry: config?.automaticRetry,
					agentConfiguration: config?.agentConfiguration,
					sessionRuntimeTools: config?.sessionRuntimeTools,
					bindPinnedModelContext: config?.bindPinnedModelContext,
					promptCacheKey: config?.promptCacheKey,
				},
				config?.agent,
			),
			cwd: effectiveCwd,
			sessionDir: injectedSessionDir ?? config?.sessionDir,
		},
		cwd: effectiveCwd,
		scenario,
		includeAgentSkills,
		agentMode,
		swarm,
	};
}
