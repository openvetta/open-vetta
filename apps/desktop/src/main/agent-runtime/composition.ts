import { join } from "node:path";
import {
	CODING_AGENT_COMPACTION_PREFIRE_OBSERVATION,
	CODING_AGENT_LIFECYCLE_ISSUE_OBSERVATION,
	CODING_AGENT_PLUGIN_CONFIGURATION_OBSERVATION,
	CODING_AGENT_SESSION_ASSISTANCE_OBSERVATION,
	CODING_AGENT_SESSION_INITIALIZATION_OBSERVATION,
	CODING_AGENT_SUBAGENT_ISSUE_OBSERVATION,
	createCodingAgentMemoryRolloverRuntime,
	publishCodingAgentExecutionRuntimeDefinition,
} from "@vetta/coding-agent/composition";
import { getAgentDir } from "@vetta/coding-agent/config";
import {
	createCodingAgentMcpRuntimeToolSource,
	createCodingAgentPluginMcpRuntime,
	createCodingAgentSharedModelController,
} from "@vetta/coding-agent/host-services";
import { AGENT_CONFIGURATION_OBSERVATION } from "@vetta/coding-agent/session-extensions";
import {
	CatalogRoutedRuntimeHostSessionBackend,
	CatalogRoutedRuntimeSessionAccessResolver,
	CompositeRuntimeSessionCatalog,
	CompositeRuntimeSessionFileHistoryReader,
	RUNTIME_AGENT_LIFECYCLE_OBSERVATION,
	RUNTIME_HOST_LIFECYCLE_OBSERVATION,
	RUNTIME_TURN_RETRY_LIFECYCLE_OBSERVATION,
	type RuntimeAgentRuntime,
	type RuntimeHostSessionBackendRouteDecision,
	RuntimeObservationHub,
	type RuntimeObservationPublisher,
	type SessionConfig,
} from "@vetta/runtime-core";
import {
	createDesktopHistoricalSessionFormat,
	createDesktopHistoricalSessionPathResolver,
	createDesktopResultArtifactRuntime,
	createDesktopRuntimeHostPlatformServices,
	createRuntimeSessionCompactionLogger,
	DesktopHistoricalSessionImportBackend,
	DesktopRuntimeBackendPool,
	type DesktopRuntimeComposition,
	DesktopRuntimeSessionCatalog,
	isSessionPathInDirectory,
	logRuntimeSessionError,
	PathFilteredRuntimeSessionCatalog,
	setDesktopSshConnectionResolver,
} from "@vetta/runtime-desktop";
import type { McpServerSupervisor } from "@vetta/runtime-mcp";
import {
	FileConversationOwnershipManager,
	FileConversationRuntimeSessionFileHistoryReader,
} from "@vetta/runtime-node/conversation";
import {
	createLoopbackSessionAffinityStream,
	createNodeKnowledgeRuntime,
	NodeTextFileStorage,
} from "@vetta/runtime-node/host";
import { loadVettaCredentials } from "@vetta/runtime-node/mcp";
import { setSandboxSessionReadRootResolver, setSandboxUserDirectoriesResolver } from "@vetta/runtime-node/sandbox";
import { normalizeSandboxDirectories } from "../../shared/sandbox-directories.js";
import { getModePrompt } from "../agent-modes/index.js";
import { createDesktopAgentObservability } from "../agent-observability/composition.js";
import { monitorSwarmWorkerSession } from "../app-monitor/app-monitor-service.js";
import { getBrowserAutomationService } from "../browser-automation/index.js";
import { getApplicationCacheService } from "../cache/application-cache-service.js";
import {
	DEFAULT_CONVERSATION_CWD,
	DEFAULT_IM_CONVERSATION_SESSION_DIR,
	readDesktopConfig,
} from "../config/desktop-config-store.js";
import { resolveDesktopRuntimeSessionRoots } from "../conversations/session-catalog-roots.js";
import { resolveSessionDefaultExecutionMode } from "../conversations/session-default-execution-mode.js";
import { resolveSessionListCwd } from "../conversations/session-paths.js";
import { mainT } from "../i18n/index.js";
import { getKnowledgeRoot } from "../knowledge/knowledge-layout.js";
import { getAppLogger } from "../logger.js";
import { getDesktopMcpAppRegistry } from "../mcp/mcp-app-runtime.js";
import { getDesktopMcpTaskCoordinator } from "../mcp/mcp-task-runtime.js";
import { getProviderGatewayService } from "../models/provider-gateway-host.js";
import { createDesktopPluginHookAdapterFactory } from "../plugins/coding-agent-hook-adapter.js";
import { pluginAgentContributionService } from "../plugins/plugin-catalog.js";
import { getDesktopCodingAgentPluginRuntimeSource } from "../plugins/plugin-runtime-service.js";
import { getDesktopRuntimeConfigurationService } from "../runtime-configuration/runtime-configuration-composition.js";
import { getSiblingProjectsService } from "../spaces/sibling-projects-instance.js";
import { getSshConnection } from "../ssh/ssh-runtime.js";
import { createDesktopSwarmHostPort } from "../swarm/desktop-swarm-host-port.js";
import { getDesktopSwarmActivity } from "../swarm/swarm-activity.js";
import { getDesktopWorkingCopies } from "../working-copies/desktop-working-copies.js";
import { createSubagentWorkspacePort } from "../working-copies/subagent-workspace-port.js";
import { resolveCodemodeSandboxAssets } from "./codemode-assets.js";
import { createCodingAgentObservationLogPort } from "./coding-agent-observation-log-port.js";
import { createDesktopRuntimeHost } from "./desktop-runtime-host.js";
import { createDesktopCodingAgentFunctionSource } from "./function-extension-source.js";
import { getOrCreateSharedModelRuntime, readDesktopMcpDebug } from "./host-services.js";
import { DesktopMcpResourceManager } from "./mcp-resource-manager.js";
import type { DesktopMcpResourceScope } from "./mcp-resource-scope.js";
import { createDesktopMcpSupervisor } from "./mcp-supervisor.js";
import { getDesktopProviderObservationRuntime } from "./provider-observation.js";
import { createDesktopPromptRuntimeSources } from "./resource-runtime.js";
import { createRuntimeLifecycleLogPort } from "./runtime-lifecycle-log-port.js";
import { createRuntimeRetryLogPort } from "./runtime-retry-log-port.js";
import { createSessionInitializationLogPort } from "./session-initialization-log-port.js";

const log = getAppLogger("runtime");

let activeMcpResources: DesktopMcpResourceManager | undefined;
let activeFileHistoryReader: FileConversationRuntimeSessionFileHistoryReader | undefined;
let activeObservabilityReclaim: (() => Promise<void>) | undefined;
const activeMcpSupervisors = new Set<McpServerSupervisor>();
let applicationMcpPrewarmRequested = false;

/**
 * 在首屏内容绘制完成后触发应用级 MCP 预热，避免在冷启动关键路径上同步执行 DPAPI 解密或拉起 MCP 进程。
 * 若在调用前尚未创建共享 runtime，则仅登记意图，待 runtime 首次建立时再启动预热。
 */
export function prewarmDesktopApplicationMcp(): Promise<void> {
	applicationMcpPrewarmRequested = true;
	if (!activeMcpResources) return Promise.resolve();
	return activeMcpResources.prewarmApplication(getAgentDir()).catch((error: unknown) => {
		log.warn("[agent-runtime] application MCP prewarm failed", error);
	});
}

/** 闲时/挂起时释放主进程只读历史缓存、已落盘的 Trace 内存记录与启动后从未被调用的 stdio MCP 子进程。 */
export async function reclaimDesktopRuntimeIdleMemory(): Promise<void> {
	activeFileHistoryReader?.clear();
	await Promise.allSettled([
		activeObservabilityReclaim?.().catch((error: unknown) => {
			log.warn("[agent-runtime] observability memory reclaim failed", error);
		}),
		...[...activeMcpSupervisors].map((supervisor) =>
			supervisor.reclaimIdleStdioServers().catch((error: unknown) => {
				log.warn("[agent-runtime] idle stdio MCP reclaim failed", error);
			}),
		),
	]);
}

export function createDesktopRuntimeComposition(): DesktopRuntimeComposition {
	// 远程项目的工具环境要按 hostId 取 SSH 连接，而主机配置属于应用层，
	// runtime-desktop 不能反向依赖它，所以在这里把实现注册进去。
	setDesktopSshConnectionResolver(getSshConnection);
	const observability = createDesktopAgentObservability(getAgentDir(), log);
	const reclaimObservability = () => observability.reclaimMemory();
	activeObservabilityReclaim = reclaimObservability;
	const fileHistoryReader = new FileConversationRuntimeSessionFileHistoryReader();
	activeFileHistoryReader = fileHistoryReader;
	const observationHub = new RuntimeObservationHub({
		onIssue: (issue) => log.warn("[runtime-observation] application hub issue", issue),
	});
	observationHub.attach(observability.port, { id: "desktop.agent-observability" });
	observationHub.attach(createSessionInitializationLogPort(log), {
		id: "desktop.session-initialization-log",
		domains: [CODING_AGENT_SESSION_INITIALIZATION_OBSERVATION.domain],
	});
	observationHub.attach(createRuntimeLifecycleLogPort(log), {
		id: "desktop.runtime-lifecycle-log",
		domains: [
			RUNTIME_AGENT_LIFECYCLE_OBSERVATION.domain,
			RUNTIME_HOST_LIFECYCLE_OBSERVATION.domain,
			AGENT_CONFIGURATION_OBSERVATION.domain,
		],
	});
	observationHub.attach(createRuntimeRetryLogPort(log), {
		id: "desktop.runtime-retry-log",
		domains: [RUNTIME_TURN_RETRY_LIFECYCLE_OBSERVATION.domain],
	});
	observationHub.attach(createCodingAgentObservationLogPort(log), {
		id: "desktop.coding-agent-observation-log",
		domains: [
			CODING_AGENT_COMPACTION_PREFIRE_OBSERVATION.domain,
			CODING_AGENT_LIFECYCLE_ISSUE_OBSERVATION.domain,
			CODING_AGENT_PLUGIN_CONFIGURATION_OBSERVATION.domain,
			CODING_AGENT_SESSION_ASSISTANCE_OBSERVATION.domain,
			CODING_AGENT_SUBAGENT_ISSUE_OBSERVATION.domain,
		],
	});
	const platformServices = createDesktopRuntimeHostPlatformServices();
	const modelRuntime = getOrCreateSharedModelRuntime();
	const mcpTaskCoordinator = getDesktopMcpTaskCoordinator();
	const mcpAppHost = getDesktopMcpAppRegistry();
	const providerObservationRuntime = getDesktopProviderObservationRuntime();
	const runtimeConfiguration = getDesktopRuntimeConfigurationService();
	const modelStream = createLoopbackSessionAffinityStream(providerObservationRuntime?.streamFn);
	const getDefaultExecutionMode = async (config: SessionConfig) =>
		resolveSessionDefaultExecutionMode(await readDesktopConfig(), config.sessionPath);
	const sessionExtensionFunctions = createDesktopCodingAgentFunctionSource();
	const historicalFormat = createDesktopHistoricalSessionFormat();
	const defaultResultArtifacts = createDesktopResultArtifactRuntime(getAgentDir());
	// 正式版与 dev:home 等多个实例可能共用 ~/.vetta：会话打开期间持有进程级所有权，
	// 另一实例恢复同一会话会被拒绝，而不是把这边正在跑的回合判为中断。
	const conversationOwnershipManager = new FileConversationOwnershipManager();
	const conversationCatalog = new DesktopRuntimeSessionCatalog({
		resolveRoots: resolveDesktopRuntimeSessionRoots,
		artifactCleaner: defaultResultArtifacts.sessionArtifactCleaner,
		ownershipManager: conversationOwnershipManager,
		summaryCacheDirectory: getApplicationCacheService().namespace("session-summaries").rootDir,
	});
	const imConversationCatalog = new PathFilteredRuntimeSessionCatalog(conversationCatalog, (sessionPath) =>
		isSessionPathInDirectory(sessionPath, DEFAULT_IM_CONVERSATION_SESSION_DIR),
	);
	const desktopRuntimeCatalog = new PathFilteredRuntimeSessionCatalog(
		conversationCatalog,
		(sessionPath) => !isSessionPathInDirectory(sessionPath, DEFAULT_IM_CONVERSATION_SESSION_DIR),
	);
	const createRuntimeBackendPool = (
		agentRuntime: RuntimeAgentRuntime,
		observationPublisher: RuntimeObservationPublisher,
	) => {
		const createManagedMcpSource = async (resourceScope: DesktopMcpResourceScope, cwd: string, agentDir: string) => {
			const startedAt = Date.now();
			log.info("MCP source initialization started", { resourceScope });
			const resultArtifacts = createDesktopResultArtifactRuntime(agentDir);
			const supervisor = createDesktopMcpSupervisor({
				projectRoot: cwd,
				agentDir,
				debug: readDesktopMcpDebug(cwd, agentDir),
				resourceScope,
			});
			activeMcpSupervisors.add(supervisor);
			let source: Awaited<ReturnType<typeof createCodingAgentMcpRuntimeToolSource>>;
			try {
				source = await createCodingAgentMcpRuntimeToolSource({
					supervisor,
					resultPolicy: resultArtifacts.mcpToolResultPolicy,
					taskCoordinator: mcpTaskCoordinator,
					appHost: mcpAppHost,
				});
			} catch (error) {
				activeMcpSupervisors.delete(supervisor);
				throw error;
			}
			log.info("MCP source initialization completed", {
				resourceScope,
				elapsedMs: Date.now() - startedAt,
				...supervisor.getStats(),
			});
			return {
				source: source.source,
				dispose: async () => {
					activeMcpSupervisors.delete(supervisor);
					await source.dispose();
				},
			};
		};
		const mcpResources = new DesktopMcpResourceManager({
			createApplicationSource: (agentDir) =>
				createManagedMcpSource("application", DEFAULT_CONVERSATION_CWD, agentDir),
			createWorkspaceSource: ({ cwd, agentDir }) => createManagedMcpSource("workspace", cwd, agentDir),
			resolveApplicationRevision: (agentDir) => {
				const credentials = loadVettaCredentials(agentDir);
				return credentials ? `authenticated:${credentials.baseUrl}` : "anonymous";
			},
		});
		const runtimeBackendPool = new DesktopRuntimeBackendPool({
			observationPublisher,
			readUnavailableModelMessage: () => mainT("runtime.noAvailableModel"),
			compositionDefaults: {
				tracer: observability.tracer,
				tracing: { captureContent: false, detail: "standard" },
				agentRuntime: { runtime: agentRuntime },
				conversationOwnershipManager,
				modelRegistry: modelRuntime,
				resolveCompactionSettings: () => runtimeConfiguration.readCompactionSettings(),
				resolveToolDisclosure: () => runtimeConfiguration.readToolDisclosureMode(),
				resolveCodemodeLevel: () => runtimeConfiguration.readCodemodeLevel(),
				codemodeSandboxAssets: resolveCodemodeSandboxAssets(),
				readSessionAssistancePreference: async (operation) => {
					const { sessionAssistance } = await readDesktopConfig();
					// 分支命名和标题一样是一次性的短输出，跟随标题的模型设置。
					return operation === "next-prompts.generate"
						? sessionAssistance?.promptPrediction
						: sessionAssistance?.title;
				},
				createPromptRuntimeSources: createDesktopPromptRuntimeSources,
				// Subagent types that declare isolation get a working copy (ADR-0181).
				subagentWorkspacePort: createSubagentWorkspacePort(getDesktopWorkingCopies()),
				swarmHost: createDesktopSwarmHostPort({
					workingCopies: getDesktopWorkingCopies(),
					reportWorkerSession: monitorSwarmWorkerSession,
					reportActivity: (activity) => getDesktopSwarmActivity().report(activity),
					browserProfileLeases: () => getBrowserAutomationService().profileLeases,
				}),
				createPluginRuntime: () => getDesktopCodingAgentPluginRuntimeSource(),
				// 工作模式注册表归 desktop 所有（ADR-0071 修订）：coding-agent 只保留 core.mode
				// 槽位，正文由这里按会话固化的 agentMode 解析注入。
				resolveModePrompt: getModePrompt,
				sessionExtensionFunctions,
				knowledgeRuntime:
					process.env.VETTA_KNOWLEDGE_DISABLED === "1"
						? undefined
						: createNodeKnowledgeRuntime(getKnowledgeRoot()),
				createMemoryRolloverRuntime: (options) => {
					const memoryFile = options.memoryFile ?? join(options.cwd, "MEMORY.md");
					return createCodingAgentMemoryRolloverRuntime({
						cwd: options.cwd,
						memoryFile,
						memoryCharLimit: options.memoryCharLimit,
						memoryStorage: new NodeTextFileStorage(memoryFile),
						journalStorage: new NodeTextFileStorage(join(options.cwd, "JOURNAL.md")),
					});
				},
				observationHub: {
					onIssue: (issue) => log.warn("[runtime-observation] coding agent hub issue", issue),
				},
				streamFn: modelStream,
				// Read per call: a plugin's gateway service can stop while sessions stay open.
				resolveModelForCall: (model) => getProviderGatewayService().resolveModelForCall(model),
				createPluginMcpRuntime: ({ cwd, agentDir }) => {
					const resolvedAgentDir = agentDir ?? getAgentDir();
					const resultArtifacts = createDesktopResultArtifactRuntime(resolvedAgentDir);
					return createCodingAgentPluginMcpRuntime({
						supervisor: createDesktopMcpSupervisor({
							projectRoot: cwd,
							agentDir: resolvedAgentDir,
							debug: readDesktopMcpDebug(cwd, resolvedAgentDir),
							dynamicOnly: true,
						}),
						debug: readDesktopMcpDebug(cwd, resolvedAgentDir),
						resultPolicy: resultArtifacts.mcpToolResultPolicy,
						taskCoordinator: mcpTaskCoordinator,
						appHost: mcpAppHost,
					});
				},
			},
			createSessionHookAdapterFactories: ({ scenario }, { isPluginEnabled }) => [
				createDesktopPluginHookAdapterFactory({
					scenario,
					canInvoke: (pluginId) =>
						isPluginEnabled(pluginId) && pluginAgentContributionService.canInvokeHook(pluginId),
				}),
			],
			createCodingToolResultPolicy: ({ agentDir }) =>
				createDesktopResultArtifactRuntime(agentDir ?? getAgentDir()).codingToolResultPolicy,
			createMcpRuntimeSource: ({ cwd, agentDir }) =>
				mcpResources.acquire({ cwd, agentDir: agentDir ?? getAgentDir() }),
			resolveMcpRuntimeScope: ({ cwd, agentDir }) => ({
				cwd: resolveSessionListCwd(cwd),
				agentDir,
			}),
		});
		return { mcpResources, runtimeBackendPool };
	};
	const siblingProjects = getSiblingProjectsService();
	const runtime = createDesktopRuntimeHost({
		...platformServices,
		decoratePromptRequest: (sessionId, request) => siblingProjects.decoratePrompt(sessionId, request),
		getDefaultExecutionMode,
		observationPort: {
			record: (record) => observationHub.record(record),
			flush: () => observationHub.flush(),
			close: async () => {
				if (activeObservabilityReclaim === reclaimObservability) activeObservabilityReclaim = undefined;
				if (activeFileHistoryReader === fileHistoryReader) activeFileHistoryReader = undefined;
				fileHistoryReader.clear();
				await observationHub.close();
				await observability.close();
			},
		},
		createSessionBackend: ({ agents, observationPublisher }) => {
			publishCodingAgentExecutionRuntimeDefinition(agents);
			const { mcpResources, runtimeBackendPool } = createRuntimeBackendPool(agents, observationPublisher);
			activeMcpResources = mcpResources;
			if (applicationMcpPrewarmRequested) {
				void mcpResources.prewarmApplication(getAgentDir()).catch((error: unknown) => {
					log.warn("[agent-runtime] application MCP prewarm failed", error);
				});
			}
			const historicalSessionImportBackend = new DesktopHistoricalSessionImportBackend(runtimeBackendPool);
			return new CatalogRoutedRuntimeHostSessionBackend({
				defaultBackend: runtimeBackendPool,
				defaultRouteId: "runtime",
				routes: [
					{
						id: "historical-session-import",
						catalog: historicalFormat.sessionCatalog,
						backend: historicalSessionImportBackend,
					},
					{ id: "runtime", catalog: desktopRuntimeCatalog, backend: runtimeBackendPool },
				],
				onRoute: logSessionRoute,
				dispose: async () => {
					if (activeMcpResources === mcpResources) activeMcpResources = undefined;
					try {
						await runtimeBackendPool.dispose();
					} finally {
						await mcpResources.dispose();
					}
				},
			});
		},
		// 旧格式会话先换算成导入后的文件，已打开的同一会话直接复用，不会被组合第二次。
		resolveSessionPath: createDesktopHistoricalSessionPathResolver(historicalFormat.sessionCatalog),
		sessionCatalog: new CompositeRuntimeSessionCatalog(
			[historicalFormat.sessionCatalog, conversationCatalog],
			platformServices.pathServices.normalize,
		),
		sessionFileHistoryReader: new CompositeRuntimeSessionFileHistoryReader([
			historicalFormat.sessionFileHistoryReader,
			fileHistoryReader,
		]),
		sessionAccessResolver: new CatalogRoutedRuntimeSessionAccessResolver([
			{
				catalog: historicalFormat.sessionCatalog,
				access: {
					readHistory: true,
					resume: true,
					rename: true,
					delete: true,
				},
			},
			{
				catalog: imConversationCatalog,
				access: {
					readHistory: true,
					resume: false,
					rename: true,
					delete: true,
				},
			},
			{
				catalog: desktopRuntimeCatalog,
				access: {
					readHistory: true,
					resume: true,
					rename: true,
					delete: true,
				},
			},
		]),
		sharedModelController: createCodingAgentSharedModelController(modelRuntime),
		sessionErrorObserver: (event) => logRuntimeSessionError(event, log),
		sessionCompactionObserver: createRuntimeSessionCompactionLogger(log),
	});
	// 同空间兄弟项目（ADR-0159）：prompt 前按变化告知，read 越界时实时放行。
	siblingProjects.attachRuntime(runtime);
	setSandboxSessionReadRootResolver((sessionId) => siblingProjects.readRoots(sessionId));
	// 用户在设置里长期放行的目录（ADR-0190）：每次工具调用实时读取，改完对已打开的会话也生效。
	setSandboxUserDirectoriesResolver(async () =>
		normalizeSandboxDirectories((await readDesktopConfig()).sandboxDirectories),
	);
	return { runtime };
}

function logSessionRoute(decision: RuntimeHostSessionBackendRouteDecision): void {
	if (decision.source === "default") {
		log.info(`[agent-runtime] session-route route=${decision.routeId ?? "unknown"} reason=new-session-default`);
		return;
	}
	const reason =
		decision.routeId === "historical-session-import"
			? "historical-session-import"
			: decision.routeId === "runtime"
				? "conversation-v2-catalog"
				: "unknown-catalog";
	log.info(`[agent-runtime] session-route route=${decision.routeId ?? "unknown"} reason=${reason}`);
}
