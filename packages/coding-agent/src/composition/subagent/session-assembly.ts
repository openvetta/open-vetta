import type { Message } from "@vetta/ai";
import type { EcosystemHookRuntime } from "@vetta/ecosystem-adapter";
import {
	type RuntimeObservationPublisher,
	type RuntimeResourceContext,
	runtimeObservationFailure,
} from "@vetta/runtime-core";
import { sessionExtensionObservation } from "@vetta/runtime-core/session-extensions";
import type {
	SubagentChildHandle,
	SubagentLifecycle,
	SubagentSnapshot,
	SubagentSpawnRequest,
	SubagentTypeDefinition,
	SubagentTypeRegistryLike,
} from "@vetta/runtime-subagents";
import {
	CODING_AGENT_SUBAGENT_ISSUE_OBSERVATION,
	type CodingAgentSubagentIssueOperation,
} from "../../runtime-contracts/subagent-observability.js";
import type {
	CodingAgentConversationSessionPathAssessment,
	CodingAgentSubagentChildFactory,
	CodingAgentSubagentChildFactoryContext,
	CodingAgentSubagentProfile,
	CodingAgentSubagentWorkspaceLease,
	CodingAgentSubagentWorkspacePort,
} from "../contracts/index.js";
import {
	type CodingAgentChildSessionParent,
	openCodingAgentChildSession,
	subagentConversationDir,
} from "./child-session.js";
import { createLocalSubagentId } from "./local-id.js";
import { buildSubagentNotification } from "./notification.js";
import { resolveCodingAgentSubagentProfile } from "./profile-policy.js";
import { createSubagentReportToParentToolRegistration, formatSubagentReport } from "./report-to-parent-tool.js";
import type { CodingAgentSubagentChildTodoBinding } from "./runtime.js";
import { CodingAgentSubagentRuntime } from "./runtime.js";
import { CODING_AGENT_SUBAGENTS_OBSERVATION } from "./subagent-session-extension-contract.js";

export type {
	CodingAgentSubagentChildFactory,
	CodingAgentSubagentChildFactoryContext,
} from "../contracts/index.js";
export type {
	CodingAgentChildSessionOpenRequest,
	CodingAgentChildSessionParent,
	CodingAgentSubagentChildComposition,
	CodingAgentSubagentChildCompositionRequest,
	CodingAgentSubagentChildSessionOptions,
} from "./child-session.js";

export interface CodingAgentSubagentSessionAssemblyOptions extends CodingAgentChildSessionParent {
	readonly enabled: boolean;
	readonly maxConcurrent?: number;
	readonly createEntryId?: () => string;
	readonly cwd: string;
	readonly readParentMessages: () => Promise<readonly Message[]>;
	readonly workspacePort?: CodingAgentSubagentWorkspacePort;
	readonly typeRegistry?: SubagentTypeRegistryLike<CodingAgentSubagentProfile>;
	/** False hides dispatch_workflows; the swarm experiment takes over workflow fan-out. */
	readonly workflowDispatch?: boolean;
	readonly createChildFactory?: (context: CodingAgentSubagentChildFactoryContext) => CodingAgentSubagentChildFactory;
	readonly assessChildSessionPath: (
		conversationDir: string,
		sessionId: string,
		sessionPath: string,
	) => Promise<CodingAgentConversationSessionPathAssessment>;
	readonly hookRuntime: Pick<
		EcosystemHookRuntime,
		"recordAdditionalContexts" | "runSubagentStart" | "runSubagentStop"
	>;
	readonly resourceContext: Pick<RuntimeResourceContext, "deliverAsyncContext" | "reportObservation">;
	readonly observationPublisher?: RuntimeObservationPublisher;
}

/** 组装单个父 Session 的 Subagent 能力；Composition Root 只提供宿主端口。 */
export function createCodingAgentSubagentSessionAssembly(
	options: CodingAgentSubagentSessionAssemblyOptions,
): CodingAgentSubagentRuntime | undefined {
	if (!options.enabled) return undefined;

	const lifecycle = createSubagentLifecycle(options);
	const childFactory = options.createChildFactory?.({
		cwd: options.cwd,
		scenario: options.scenario,
		readParentSessionId: options.readParentSessionId,
		readParentSessionPath: options.readParentSessionPath,
		readModel: options.readModel,
		readThinkingLevel: options.readThinkingLevel,
		readInheritedMcpView: options.readInheritedMcpView,
		readParentToolActivation: options.readParentToolActivation ?? (() => undefined),
		readExecutionPolicy: options.readExecutionPolicy,
		workspacePort: options.workspacePort,
	});
	const reopenChild = childFactory?.reopen;
	return new CodingAgentSubagentRuntime({
		parentSessionId: options.readParentSessionId(),
		maxConcurrent: options.maxConcurrent,
		createEntryId: options.createEntryId ?? createLocalSubagentId,
		lifecycle,
		formatInitialMessage: formatCodingAgentSubagentTaskMessage,
		typeRegistry: options.typeRegistry,
		workflowDispatch: options.workflowDispatch,
		readParentMessages: options.readParentMessages,
		createChild: childFactory
			? (request, type, forkContext, todo, signal) =>
					childFactory.create(
						{
							...request,
							initialTodos: todo.initialItems,
							onTodoItemsChanged: todo.onItemsChanged,
						},
						type,
						forkContext,
						signal,
					)
			: (request, type, forkContext, todo) => openChild("create", request, type, forkContext, todo, options),
		reopenChild: childFactory
			? reopenChild
				? (snapshot, type, forkContext, todo, signal) =>
						reopenChild(snapshot, type, forkContext, signal, todo.onItemsChanged)
				: undefined
			: (snapshot, type, forkContext, todo) => openChild("resume", snapshot, type, forkContext, todo, options),
		validateRecoveredChild: (snapshot) =>
			validateRecoveredSubagentTranscript(
				snapshot,
				options.readParentSessionPath(),
				options.pathPort,
				options.assessChildSessionPath,
			),
		onRecoveryIssue: (_message) => {
			observeSubagentIssue(options, "recovery", {
				category: "error",
				errorName: "SubagentRecoveryIssue",
			});
		},
		onError: (error) => observeSubagentIssue(options, "coordinator", runtimeObservationFailure(error)),
		onNotify: (agents) => {
			const payload = buildSubagentNotification(agents);
			void options.resourceContext
				.deliverAsyncContext([
					{
						type: "subagent-notification",
						content: [{ type: "text", text: payload.text }],
						modelVisible: true,
						display: true,
					},
				])
				.catch((error: unknown) => {
					observeSubagentIssue(options, "notification-delivery", runtimeObservationFailure(error));
				});
		},
		onUpdate: (agents) => {
			void options.resourceContext
				.reportObservation({
					...sessionExtensionObservation(CODING_AGENT_SUBAGENTS_OBSERVATION, agents),
					source: "tool",
				})
				.catch((error: unknown) => {
					observeSubagentIssue(options, "session-observation", runtimeObservationFailure(error));
				});
		},
	});
}

function observeSubagentIssue(
	options: CodingAgentSubagentSessionAssemblyOptions,
	operation: CodingAgentSubagentIssueOperation,
	failure: ReturnType<typeof runtimeObservationFailure>,
): void {
	options.observationPublisher?.record(CODING_AGENT_SUBAGENT_ISSUE_OBSERVATION, { operation, failure });
}

function formatCodingAgentSubagentTaskMessage(snapshot: SubagentSnapshot, message: string): string {
	return [
		"<subagent_task>",
		`id: ${snapshot.id}`,
		`path: ${snapshot.path}`,
		`type: ${snapshot.agentType}`,
		`task_name: ${snapshot.taskName}`,
		"</subagent_task>",
		"",
		message,
	].join("\n");
}

async function openChild(
	operation: "create" | "resume",
	requestOrSnapshot: SubagentSpawnRequest | SubagentSnapshot,
	type: SubagentTypeDefinition<CodingAgentSubagentProfile>,
	forkContext: readonly Message[] | undefined,
	todo: CodingAgentSubagentChildTodoBinding,
	options: CodingAgentSubagentSessionAssemblyOptions,
): Promise<SubagentChildHandle> {
	const resolvedProfile = resolveCodingAgentSubagentProfile(
		type.profile,
		options.scenario,
		options.readParentToolActivation?.(),
	);
	const childSessionId =
		operation === "create"
			? (options.createEntryId ?? createLocalSubagentId)()
			: (requestOrSnapshot as SubagentSnapshot).id;
	const snapshot = operation === "resume" ? (requestOrSnapshot as SubagentSnapshot) : undefined;
	const workspaceLease = await acquireWorkspaceLease(
		options.cwd,
		childSessionId,
		requestOrSnapshot.taskName,
		resolvedProfile.workspacePolicy,
		options.workspacePort,
	);
	const reportTool = createSubagentReportToParentToolRegistration({
		id: childSessionId,
		taskName: requestOrSnapshot.taskName,
		// 父会话常阻塞在 wait_agent 里等本子代理；续跑要等父 Turn 结束才消费，等待它会互相死锁。
		onReport: async (envelope) => {
			void options.resourceContext
				.deliverAsyncContext([
					{
						type: "subagent-report",
						content: [{ type: "text", text: formatSubagentReport(envelope) }],
						modelVisible: true,
						display: true,
					},
				])
				.catch((error: unknown) => {
					observeSubagentIssue(options, "report-delivery", runtimeObservationFailure(error));
				});
		},
	});
	return await openCodingAgentChildSession(options, {
		operation,
		sessionId: childSessionId,
		sessionFile: snapshot?.sessionFile,
		profile: type.profile,
		cwd: workspaceLease.cwd,
		forkContext,
		todo,
		runtimeTools: [reportTool],
		releaseWorkspace: () => workspaceLease.release(),
	});
}

async function acquireWorkspaceLease(
	parentCwd: string,
	childId: string,
	taskName: string,
	policy: NonNullable<CodingAgentSubagentProfile["workspacePolicy"]>,
	port: CodingAgentSubagentWorkspacePort | undefined,
): Promise<CodingAgentSubagentWorkspaceLease> {
	if (policy.mode === "shared" || !port) {
		if (policy.mode === "isolated" && policy.fallback === "error") {
			throw new Error(`Subagent "${taskName}" requires an isolated workspace, but the host has no workspace port`);
		}
		return { cwd: parentCwd, mode: "shared", release: () => {} };
	}
	return await port.acquire({ parentCwd, childId, taskName, policy });
}

function createSubagentLifecycle(options: CodingAgentSubagentSessionAssemblyOptions): SubagentLifecycle {
	return {
		beforeStart: async ({ id, agentType, message }) => {
			const outcome = await options.hookRuntime.runSubagentStart(
				{ agentId: id, agentType },
				`${options.readParentSessionId()}:subagent-start:${id}`,
			);
			await options.hookRuntime.recordAdditionalContexts(outcome.additionalContexts);
			if (outcome.shouldStop || outcome.shouldBlock) {
				return {
					blockedReason:
						outcome.stopReason ?? outcome.blockReason ?? "SubagentStart ecosystem hook blocked subagent spawn",
				};
			}
			return outcome.additionalContexts.length > 0
				? { message: `${outcome.additionalContexts.join("\n\n")}\n\n${message}` }
				: undefined;
		},
		beforeStop: async ({
			id,
			agentType,
			generation,
			stopHookActive,
			lastAssistantText,
			sessionFile,
			interrupted,
		}) => {
			const outcome = await options.hookRuntime.runSubagentStop({
				agentId: id,
				agentType,
				turnId: `${options.readParentSessionId()}:subagent-stop:${id}:${generation}`,
				stopHookActive,
				lastAssistantMessage: lastAssistantText ?? null,
				agentTranscriptPath: sessionFile ?? null,
			});
			await options.hookRuntime.recordAdditionalContexts(outcome.additionalContexts);
			if (!interrupted && outcome.shouldBlock && !outcome.shouldStop && outcome.continuationFragments.length > 0) {
				return { continuation: outcome.continuationFragments.join("\n\n") };
			}
			return undefined;
		},
	};
}

async function validateRecoveredSubagentTranscript(
	snapshot: SubagentSnapshot,
	parentSessionPath: string,
	pathPort: CodingAgentSubagentSessionAssemblyOptions["pathPort"],
	assessSessionPath: CodingAgentSubagentSessionAssemblyOptions["assessChildSessionPath"],
): Promise<string | undefined> {
	const sessionFile = snapshot.sessionFile;
	if (!sessionFile) return "Recovered subagent has no child session transcript";
	const expectedDirectory = subagentConversationDir(parentSessionPath, snapshot.parentSessionId, pathPort);
	const assessment = await assessSessionPath(expectedDirectory, snapshot.id, sessionFile);
	if (assessment === "valid") return undefined;
	if (assessment === "path-mismatch") {
		return "Recovered subagent transcript does not match the parent-owned session path";
	}
	return assessment === "not-file"
		? "Recovered subagent transcript is not a file"
		: "Recovered subagent transcript is missing";
}
