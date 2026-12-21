import type { Message } from "@vetta/ai";
import type { RuntimeActiveSession, SessionConfig, SessionExecutionMode } from "@vetta/runtime-core";
import type { SessionContextRecord } from "@vetta/runtime-core/kernel";
import type { McpRuntimeToolView } from "@vetta/runtime-mcp";
import type { SubagentChildHandle } from "@vetta/runtime-subagents";
import type { CodingAgentSubagentSandboxAuthorizationRoute } from "../../execution/sandbox/authorization-routing.js";
import type { CodingAgentToolInterceptor } from "../../interception/tool/contracts.js";
import type { ConversationScenario } from "../../profiles/index.js";
import type { CodingAgentRuntimeToolRegistration, CodingAgentToolActivation } from "../../runtime-contracts/index.js";
import type {
	CodingAgentInitialToolActivations,
	CodingAgentSandboxScope,
	CodingAgentSubagentMcpPolicy,
	CodingAgentSubagentParentExecution,
	CodingAgentSubagentProfile,
} from "../contracts/index.js";
import { createCodingAgentSubagentChildHandle } from "./child-handle.js";
import { resolveCodingAgentSubagentProfile } from "./profile-policy.js";
import type { CodingAgentSubagentChildTodoBinding } from "./runtime.js";

export interface CodingAgentSubagentChildSessionOptions {
	readonly sessionId: string;
	readonly cwd: string;
	readonly parentSessionPath: string;
	readonly systemPromptAddon: string;
	readonly executionMode: SessionExecutionMode;
	readonly sandboxHostPath?: string;
	readonly linuxBubblewrapPath?: string;
	readonly macosSandboxExecPath?: string;
	readonly forkContextMessages?: readonly Message[];
	readonly initialToolActivations?: CodingAgentInitialToolActivations;
	readonly sessionRuntimeTools?: readonly CodingAgentRuntimeToolRegistration[];
	readonly backgroundNotifications?: "continue" | "append";
	readonly deniedToolNames?: readonly string[];
	readonly toolInterceptor?: CodingAgentToolInterceptor;
	readonly sandboxScope?: CodingAgentSandboxScope;
}

export interface CodingAgentSubagentChildCompositionRequest {
	readonly conversationDir: string;
	readonly cwd: string;
	readonly initialModel: NonNullable<SessionConfig["model"]>;
	readonly initialThinkingLevel: NonNullable<SessionConfig["thinkingLevel"]>;
	readonly activation: CodingAgentToolActivation;
	readonly inheritedMcpView: McpRuntimeToolView;
	readonly skillPolicy: NonNullable<CodingAgentSubagentProfile["skillPolicy"]>;
	readonly sandboxAuthorizationRoute: CodingAgentSubagentSandboxAuthorizationRoute;
}

export interface CodingAgentSubagentChildComposition {
	createSession(options: CodingAgentSubagentChildSessionOptions): Promise<RuntimeActiveSession>;
	resumeSession(options: CodingAgentSubagentChildSessionOptions): Promise<RuntimeActiveSession>;
	appendSessionContext(sessionId: string, records: readonly SessionContextRecord[]): void;
	deliverSessionContext(sessionId: string, records: readonly SessionContextRecord[]): Promise<void>;
	/** Queues text into the running turn; false when the session is idle and nothing was queued. */
	steerSession(sessionId: string, text: string): Promise<boolean>;
	stopSessionProcesses(sessionId: string): Promise<void>;
	dispose(): Promise<void>;
}

export type CodingAgentChildPathPort = { dirname(path: string): string; join(...parts: readonly string[]): string };

/** What a child session reads from its parent at the moment it is opened. */
export interface CodingAgentChildSessionParent {
	readonly scenario: ConversationScenario;
	readonly pathPort?: CodingAgentChildPathPort;
	readonly readParentSessionId: () => string;
	readonly readParentSessionPath: () => string;
	readonly readModel: () => NonNullable<SessionConfig["model"]>;
	readonly readThinkingLevel: () => NonNullable<SessionConfig["thinkingLevel"]>;
	readonly readInheritedMcpView: () => Promise<McpRuntimeToolView>;
	readonly readParentToolActivation?: () => CodingAgentToolActivation | undefined;
	/** Read at each child creation, so a child follows the parent's mode at that moment. */
	readonly readParentExecution: () => CodingAgentSubagentParentExecution;
	/** Tools the parent has loaded; a new child starts with them so it need not search again. */
	readonly readParentLoadedToolNames?: () => readonly string[];
	readonly createChildComposition: (
		request: CodingAgentSubagentChildCompositionRequest,
	) => Promise<CodingAgentSubagentChildComposition>;
}

export interface CodingAgentChildSessionOpenRequest {
	readonly operation: "create" | "resume";
	readonly sessionId: string;
	/** Who the user sees asking on this child's sandbox approvals in the parent session. */
	readonly requester: { readonly kind: "subagent" | "swarm-worker"; readonly name: string };
	/** Transcript of the child being resumed; its directory is reused. */
	readonly sessionFile?: string;
	readonly profile: CodingAgentSubagentProfile;
	/** Working directory chosen by the caller (the parent's, a lease's, or a working copy). */
	readonly cwd: string;
	readonly forkContext?: readonly Message[];
	readonly todo: CodingAgentSubagentChildTodoBinding;
	/** Caller tools added after the profile's own runtime tools. */
	readonly runtimeTools?: readonly CodingAgentRuntimeToolRegistration[];
	/**
	 * `append` for a child whose turns a scheduler starts: a finished background command then only adds
	 * its notice and emits `background_settled`, and the child does not continue on its own.
	 */
	readonly backgroundNotifications?: "continue" | "append";
	/** Tools the child never offers its model, on top of what its profile leaves out. */
	readonly deniedToolNames?: readonly string[];
	/** The caller's own check on every tool call of the child, run with its permission gates. */
	readonly toolInterceptor?: CodingAgentToolInterceptor;
	/** Adjusts the child's OS sandbox in sandbox mode: narrows where it writes, adds paths it may only read. */
	readonly sandboxScope?: CodingAgentSandboxScope;
	/**
	 * Called once the child session is open; the returned function runs when the handle is disposed.
	 * For callers that watch the session itself, such as a usage monitor.
	 */
	readonly onSessionOpened?: (session: RuntimeActiveSession) => (() => void) | undefined;
	/**
	 * Runs after the child composition is disposed (or when opening fails). Leave it out when the
	 * caller owns the workspace: disposing the handle then never touches the working directory.
	 */
	readonly releaseWorkspace?: () => Promise<void> | void;
}

/** Opens one Coding Agent child session in a caller-chosen directory and narrows it to a child handle. */
export async function openCodingAgentChildSession(
	parent: CodingAgentChildSessionParent,
	request: CodingAgentChildSessionOpenRequest,
): Promise<SubagentChildHandle> {
	const releaseWorkspace = async () => {
		await request.releaseWorkspace?.();
	};
	const { operation, profile, todo } = request;
	const resolvedProfile = resolveCodingAgentSubagentProfile(
		profile,
		parent.scenario,
		parent.readParentToolActivation?.(),
	);
	const childSessionId = request.sessionId;
	const childCwd = request.cwd;
	const parentSessionId = parent.readParentSessionId();
	const childConversationDir = request.sessionFile
		? dirname(request.sessionFile, parent.pathPort)
		: subagentConversationDir(parent.readParentSessionPath(), parentSessionId, parent.pathPort);
	const inheritedMcpView = await readChildMcpView(parent, resolvedProfile.mcpPolicy);
	const sessionRuntimeTools = filterDeniedRuntimeTools(
		[...(profile.createRuntimeTools?.(childCwd) ?? []), ...(request.runtimeTools ?? [])],
		resolvedProfile.mcpPolicy.mode === "inherit" ? resolvedProfile.mcpPolicy.denyNamePrefixes : undefined,
	);
	const additionallyEnabledToolNames = [
		...sessionRuntimeTools.map(({ tool }) => tool.name),
		...(resolvedProfile.todoPolicy.mode === "enabled" ? ["todo"] : []),
	];
	let childComposition: CodingAgentSubagentChildComposition;
	try {
		childComposition = await parent.createChildComposition({
			conversationDir: childConversationDir,
			cwd: childCwd,
			initialModel: parent.readModel(),
			initialThinkingLevel: parent.readThinkingLevel(),
			activation: withAdditionalTools(
				withInheritedMcpTools(resolvedProfile.activation, inheritedMcpView),
				additionallyEnabledToolNames,
			),
			inheritedMcpView,
			skillPolicy: resolvedProfile.skillPolicy,
			sandboxAuthorizationRoute: {
				parentSessionId,
				subagentSessionId: childSessionId,
				taskName: request.requester.name,
				originKind: request.requester.kind,
			},
		});
	} catch (error) {
		await releaseWorkspace();
		throw error;
	}
	try {
		const parentExecution = parent.readParentExecution();
		const childOptions: CodingAgentSubagentChildSessionOptions = {
			sessionId: childSessionId,
			cwd: childCwd,
			parentSessionPath: parent.readParentSessionPath(),
			systemPromptAddon: profile.systemPromptAddon,
			executionMode: parentExecution.mode,
			...(parentExecution.sandboxHostPath === undefined ? {} : { sandboxHostPath: parentExecution.sandboxHostPath }),
			...(parentExecution.linuxBubblewrapPath === undefined
				? {}
				: { linuxBubblewrapPath: parentExecution.linuxBubblewrapPath }),
			...(parentExecution.macosSandboxExecPath === undefined
				? {}
				: { macosSandboxExecPath: parentExecution.macosSandboxExecPath }),
			forkContextMessages: operation === "create" ? request.forkContext : undefined,
			initialToolActivations:
				operation === "create"
					? { parentSessionId, toolNames: [...(parent.readParentLoadedToolNames?.() ?? [])] }
					: undefined,
			sessionRuntimeTools,
			...(request.backgroundNotifications ? { backgroundNotifications: request.backgroundNotifications } : {}),
			...(request.deniedToolNames?.length ? { deniedToolNames: request.deniedToolNames } : {}),
			...(request.toolInterceptor ? { toolInterceptor: request.toolInterceptor } : {}),
			...(request.sandboxScope ? { sandboxScope: request.sandboxScope } : {}),
		};
		const childSession =
			operation === "create"
				? await childComposition.createSession(childOptions)
				: await childComposition.resumeSession(childOptions);
		const childSessionFile = childSession.sessionPath;
		const stopWatching = request.onSessionOpened?.(childSession);
		return createCodingAgentSubagentChildHandle({
			session: childSession,
			sessionFile: childSessionFile,
			appendContext: (records) => childComposition.appendSessionContext(childSession.sessionId, records),
			deliverContext: (records) => childComposition.deliverSessionContext(childSession.sessionId, records),
			steer: (text) => childComposition.steerSession(childSession.sessionId, text),
			stopProcesses: () => childComposition.stopSessionProcesses(childSession.sessionId),
			onTodoItemsChanged:
				resolvedProfile.todoPolicy.mode === "enabled" ? (items) => todo.onItemsChanged(items) : undefined,
			disposeComposition: async () => {
				stopWatching?.();
				try {
					await childComposition.dispose();
				} finally {
					await releaseWorkspace();
				}
			},
		});
	} catch (error) {
		try {
			await childComposition.dispose();
		} finally {
			await releaseWorkspace();
		}
		throw error;
	}
}

/** Parent-owned directory that holds every child transcript of one parent session. */
export function subagentConversationDir(
	parentSessionPath: string,
	parentSessionId: string,
	pathPort: CodingAgentChildPathPort | undefined,
): string {
	return joinPath(dirname(parentSessionPath, pathPort), [".subagents", parentSessionId], pathPort);
}

function withAdditionalTools(
	activation: CodingAgentToolActivation,
	toolNames: readonly string[],
): CodingAgentToolActivation {
	if (toolNames.length === 0) return activation;
	if (activation.mode === "explicit") {
		return { mode: "explicit", toolNames: [...new Set([...activation.toolNames, ...toolNames])] };
	}
	return {
		...activation,
		additionallyEnabledToolNames: [...new Set([...(activation.additionallyEnabledToolNames ?? []), ...toolNames])],
	};
}

function filterDeniedRuntimeTools(
	registrations: readonly CodingAgentRuntimeToolRegistration[],
	prefixes: readonly string[] | undefined,
): readonly CodingAgentRuntimeToolRegistration[] {
	if (!prefixes || prefixes.length === 0) return registrations;
	return registrations.filter(({ tool }) => !prefixes.some((prefix) => tool.name.startsWith(prefix)));
}

async function readChildMcpView(
	parent: CodingAgentChildSessionParent,
	policy: CodingAgentSubagentMcpPolicy,
): Promise<McpRuntimeToolView> {
	switch (policy.mode) {
		case "none":
			return EMPTY_MCP_TOOL_VIEW;
		case "inherit":
			return filterDeniedMcpTools(await parent.readInheritedMcpView(), policy.denyNamePrefixes);
		case "allow": {
			const view = await parent.readInheritedMcpView();
			return {
				tools: view.tools.filter(
					({ serverName }) => serverName !== undefined && policy.serverNames.includes(serverName),
				),
			};
		}
	}
}

function filterDeniedMcpTools(view: McpRuntimeToolView, prefixes: readonly string[] | undefined): McpRuntimeToolView {
	if (!prefixes || prefixes.length === 0) return view;
	return {
		tools: view.tools.filter(({ tool }) => !prefixes.some((prefix) => tool.name.startsWith(prefix))),
	};
}

function withInheritedMcpTools(
	activation: CodingAgentToolActivation,
	inheritedView: McpRuntimeToolView,
): CodingAgentToolActivation {
	if (activation.mode === "scope" || inheritedView.tools.length === 0) return activation;
	return {
		mode: "explicit",
		toolNames: [...new Set([...activation.toolNames, ...inheritedView.tools.map(({ tool }) => tool.name)])],
	};
}

function dirname(path: string, pathPort: CodingAgentChildPathPort | undefined): string {
	if (pathPort) return pathPort.dirname(path);
	const separatorIndex = Math.max(path.lastIndexOf("/"), path.lastIndexOf("\\"));
	if (separatorIndex < 0) return ".";
	if (separatorIndex === 0) return path.slice(0, 1);
	return path.slice(0, separatorIndex);
}

function joinPath(base: string, parts: readonly string[], pathPort: CodingAgentChildPathPort | undefined): string {
	if (pathPort) return pathPort.join(base, ...parts);
	const normalizedBase = base.replace(/[\\/]+$/u, "");
	// Hosts with a real path port still own canonical normalization.
	const separator = base.includes("\\") ? "\\" : "/";
	return [normalizedBase || ".", ...parts].join(separator);
}

const EMPTY_MCP_TOOL_VIEW: McpRuntimeToolView = Object.freeze({ tools: Object.freeze([]) });
