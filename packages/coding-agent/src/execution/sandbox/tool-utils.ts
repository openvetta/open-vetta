import { dirname, isAbsolute } from "node:path";
import type { RuntimeToolDefinition } from "@vetta/runtime-core/kernel";
import type { SandboxPermissionRequest } from "@vetta/runtime-core/sandbox";
import type { CodingToolRegistration } from "@vetta/runtime-tools";
import type { CodingAgentSandboxToolSet } from "../../composition/contracts/session-execution-environment.js";
import type { CodingAgentSandboxAuthorizationPort } from "./authorization-contract.js";
import {
	type CodingAgentSandboxPermissionContext,
	confirmSandboxPermission,
	isSensitiveSandboxRequest,
} from "./permission-policy.js";

export interface SandboxRuntimeToolOptions {
	readonly cwd: string;
	readonly authorization: CodingAgentSandboxAuthorizationPort;
	readonly toolSet: CodingAgentSandboxToolSet;
	/** Resolves the current session id at execute-time. Required for session-scoped grant cache. */
	readonly getSessionId?: () => string | undefined;
}

export function createSandboxToolRegistrations(options: SandboxRuntimeToolOptions): readonly CodingToolRegistration[] {
	return [
		withTool(options.toolSet.read, wrapWorkspaceGuard(options.toolSet.read.tool, options)),
		withTool(options.toolSet.write, wrapWorkspaceGuard(options.toolSet.write.tool, options)),
		withTool(options.toolSet.edit, wrapWorkspaceGuard(options.toolSet.edit.tool, options)),
		withTool(options.toolSet.command, wrapShellPermissionGuard(options.toolSet.command.tool, options)),
	];
}

function withTool<TInput extends object>(
	registration: CodingToolRegistration<TInput>,
	tool: RuntimeToolDefinition<TInput>,
): CodingToolRegistration<TInput> {
	return { ...registration, tool };
}

/** 只读工具越过工作区时按 file.read 询问，写入类按 file.write。 */
const READ_ONLY_TOOL_NAMES: ReadonlySet<string> = new Set(["read", "ls", "glob", "grep", "find", "tree"]);
/** 这些工具会递归进入目标目录，目标本身不在拒绝列表里还不够。 */
const RECURSIVE_TOOL_NAMES: ReadonlySet<string> = new Set(["glob", "grep", "find", "tree"]);

function readStringParam(params: unknown, name: string): string | undefined {
	if (!params || typeof params !== "object" || !(name in params)) return undefined;
	const value = (params as Record<string, unknown>)[name];
	return typeof value === "string" ? value : undefined;
}

/** glob 的绝对 pattern 会取代 path 成为搜索根：取第一个通配符之前的目录。 */
function globPatternRoot(pattern: string | undefined): string | undefined {
	if (!pattern || !isAbsolute(pattern)) return undefined;
	const wildcard = pattern.search(/[*?[{]/);
	const literalPrefix = wildcard === -1 ? pattern : pattern.slice(0, wildcard);
	// 前缀可能停在半个文件名上（/home/u/.s*），它所在的目录才是搜索根。
	return dirname(`${literalPrefix}*`);
}

/** 工具实际会访问的路径；递归工具省略 path 时访问的是工作区根。 */
function resolveGuardedPath(toolName: string, params: unknown): string | undefined {
	if (toolName === "glob") {
		const patternRoot = globPatternRoot(readStringParam(params, "pattern"));
		if (patternRoot) return patternRoot;
	}
	const path = readStringParam(params, "path");
	if (path !== undefined) return path;
	return RECURSIVE_TOOL_NAMES.has(toolName) ? "." : undefined;
}

function createPermissionContext(
	authorization: CodingAgentSandboxAuthorizationPort,
): CodingAgentSandboxPermissionContext {
	return { authorization };
}

export function wrapWorkspaceGuard<TInput extends object>(
	tool: RuntimeToolDefinition<TInput>,
	options: SandboxRuntimeToolOptions,
): RuntimeToolDefinition<TInput> {
	return {
		...tool,
		async execute(request) {
			const sessionId = options.getSessionId?.() ?? request.sessionId;
			const requestedPath = resolveGuardedPath(tool.name, request.input);
			if (requestedPath) {
				const access = await options.toolSet.hostServices.resolveWorkspacePathAccess(requestedPath, options.cwd);
				options.toolSet.hostServices.assertPathNotDenied(access.targetBoundary, tool.name);
				options.toolSet.hostServices.assertPathNotDenied(access.targetPath, tool.name);
				if (RECURSIVE_TOOL_NAMES.has(tool.name)) {
					options.toolSet.hostServices.assertSearchRootNotDenied(access.targetBoundary, tool.name);
				}
				if (
					!access.allowed &&
					!(await isSessionReadableTarget(
						tool.name,
						sessionId,
						access.targetBoundary,
						options.toolSet.hostServices,
					))
				) {
					const capability: SandboxPermissionRequest["capability"] = READ_ONLY_TOOL_NAMES.has(tool.name)
						? "file.read"
						: "file.write";
					const permissionRequest: SandboxPermissionRequest = {
						capability,
						toolName: tool.name,
						target: requestedPath,
						resolvedTarget: access.targetBoundary,
						grantRoot: access.targetBoundary,
						reason: `${tool.name} target is outside the workspace sandbox`,
					};
					const cached = sessionId
						? options.toolSet.hostServices.findSessionGrant(sessionId, permissionRequest)
						: undefined;
					if (!cached) {
						const decision = await confirmSandboxPermission(
							createPermissionContext(options.authorization),
							sessionId,
							permissionRequest,
							options.toolSet.hostServices.isDeniedPath,
							request.signal,
						);
						if (decision === "deny") {
							const currentAccess = await options.toolSet.hostServices.resolveWorkspacePathAccess(
								requestedPath,
								options.cwd,
							);
							if (currentAccess.allowed) return tool.execute(request);
							throw new Error(
								`Access denied by sandbox: "${requestedPath}" is outside workspace root for tool "${tool.name}".` +
									`\nworkspace=${currentAccess.workspaceRoot}` +
									`\nresolved=${currentAccess.targetBoundary}`,
							);
						} else if (
							decision === "allow_session" &&
							sessionId &&
							!isSensitiveSandboxRequest(permissionRequest, options.toolSet.hostServices.isDeniedPath)
						) {
							options.toolSet.hostServices.addSessionGrant(sessionId, permissionRequest);
						}
						// 审批可能等了很久；授权照常记下，但用户已改口时不再执行。
						request.throwIfSuperseded?.();
					}
				}
			}
			return tool.execute(request);
		},
	};
}

/** 只读工具享受会话级额外可读根目录；write/edit 仍逐次确认。 */
async function isSessionReadableTarget(
	toolName: string,
	sessionId: string | undefined,
	targetBoundary: string,
	hostServices: CodingAgentSandboxToolSet["hostServices"],
): Promise<boolean> {
	if (!READ_ONLY_TOOL_NAMES.has(toolName) || !sessionId || !hostServices.findSessionReadRoot) return false;
	try {
		return (await hostServices.findSessionReadRoot(sessionId, targetBoundary)) !== undefined;
	} catch {
		return false;
	}
}

export function wrapShellPermissionGuard<TInput extends object>(
	tool: RuntimeToolDefinition<TInput>,
	options: SandboxRuntimeToolOptions,
): RuntimeToolDefinition<TInput> {
	return {
		...tool,
		async execute(request) {
			const command = readStringParam(request.input, "command");
			const permissionRequests = command
				? options.toolSet.hostServices.collectShellWritePermissionRequests(command, options.cwd)
				: [];
			const sessionId = options.getSessionId?.() ?? request.sessionId;
			const allowWriteRoots: string[] = [];
			for (const permissionRequest of permissionRequests) {
				const cached = sessionId
					? options.toolSet.hostServices.findSessionGrant(sessionId, permissionRequest)
					: undefined;
				if (cached) {
					if (permissionRequest.grantRoot) allowWriteRoots.push(permissionRequest.grantRoot);
					continue;
				}
				const decision = await confirmSandboxPermission(
					createPermissionContext(options.authorization),
					sessionId,
					permissionRequest,
					options.toolSet.hostServices.isDeniedPath,
					request.signal,
				);
				if (decision === "deny") {
					throw new Error(
						`Access denied by sandbox: shell command requires write permission outside workspace.` +
							`\ntarget=${permissionRequest.target}` +
							`\nresolved=${permissionRequest.resolvedTarget}` +
							(permissionRequest.grantRoot ? `\ngrantRoot=${permissionRequest.grantRoot}` : ""),
					);
				}
				if (
					decision === "allow_session" &&
					sessionId &&
					!isSensitiveSandboxRequest(permissionRequest, options.toolSet.hostServices.isDeniedPath)
				) {
					options.toolSet.hostServices.addSessionGrant(sessionId, permissionRequest);
				}
				request.throwIfSuperseded?.();
				if (permissionRequest.grantRoot) allowWriteRoots.push(permissionRequest.grantRoot);
			}

			if (allowWriteRoots.length === 0) return tool.execute(request);
			const uniqueAllowWriteRoots = Array.from(new Set(allowWriteRoots));
			return options.toolSet.hostServices.runWithShellGrant(
				options.cwd,
				{
					allowReadRoots: uniqueAllowWriteRoots,
					allowWriteRoots: uniqueAllowWriteRoots,
				},
				() => tool.execute(request),
			);
		},
	};
}
