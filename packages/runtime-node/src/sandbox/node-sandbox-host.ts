import type {
	SandboxPermissionRequest,
	SandboxSessionGrantEntry,
	SandboxShellGrant,
} from "@vetta/runtime-core/sandbox";
import type { ForegroundCommandOperations } from "@vetta/runtime-tools";
import type { NodeSandboxPlatform, NodeSandboxScope, NodeSandboxShell } from "./commands/contracts.js";
import { createLinuxBubblewrapCommandOperations } from "./commands/linux-bubblewrap.js";
import { createMacosSeatbeltCommandOperations } from "./commands/macos-seatbelt.js";
import { createWindowsSandboxCommandOperations } from "./commands/windows-host.js";
import {
	addSessionGrant,
	assertSandboxPathNotDenied,
	assertSandboxSearchRootNotDenied,
	collectShellWritePermissionRequests,
	findSessionGrant,
	findSessionReadRoot,
	isDeniedSandboxPath,
	runWithSandboxShellGrant,
} from "./sandbox-permissions.js";
import { type NodeWorkspacePathAccess, resolveNodeWorkspacePathAccess } from "./workspace-path-access.js";

export interface NodeSandboxHostOptions {
	readonly platform?: NodeJS.Platform;
	readonly windowsSandboxHostPath?: string;
	readonly linuxBubblewrapPath?: string;
	readonly macosSandboxExecPath?: string;
	readonly resolveShell?: () => NodeSandboxShell;
	readonly commandOperations?: ForegroundCommandOperations;
	/** Narrows what this session's commands may write and adds what they may read (macOS and Linux). */
	readonly scope?: NodeSandboxScope;
}

export interface NodeSandboxHost {
	readonly platform: NodeSandboxPlatform;
	readonly commandOperations: ForegroundCommandOperations;
	resolveWorkspacePathAccess(requestedPath: string, workspaceCwd: string): Promise<NodeWorkspacePathAccess>;
	assertPathNotDenied(targetPath: string, toolName: string): void;
	assertSearchRootNotDenied(rootPath: string, toolName: string): void;
	collectShellWritePermissionRequests(command: string, cwd: string): SandboxPermissionRequest[];
	isDeniedPath(targetPath: string): boolean;
	findSessionGrant(sessionId: string, request: SandboxPermissionRequest): SandboxSessionGrantEntry | undefined;
	addSessionGrant(sessionId: string, request: SandboxPermissionRequest): SandboxSessionGrantEntry;
	/** read 越过 cwd 时，目标是否落在本会话额外可读的根目录里（如同空间兄弟项目）。 */
	findSessionReadRoot(sessionId: string, targetBoundary: string): Promise<string | undefined>;
	runWithShellGrant<T>(cwd: string, grant: SandboxShellGrant, callback: () => Promise<T>): Promise<T>;
}

export function createNodeSandboxHost(options: NodeSandboxHostOptions = {}): NodeSandboxHost | undefined {
	const platform = resolveSupportedPlatform(options.platform ?? process.platform);
	if (!platform) return undefined;
	const commandOperations = options.commandOperations ?? createPlatformCommandOperations(platform, options);
	return {
		platform,
		commandOperations,
		resolveWorkspacePathAccess: resolveNodeWorkspacePathAccess,
		assertPathNotDenied: assertSandboxPathNotDenied,
		assertSearchRootNotDenied: assertSandboxSearchRootNotDenied,
		collectShellWritePermissionRequests,
		isDeniedPath: isDeniedSandboxPath,
		findSessionGrant,
		addSessionGrant,
		findSessionReadRoot,
		runWithShellGrant: runWithSandboxShellGrant,
	};
}

function resolveSupportedPlatform(platform: NodeJS.Platform): NodeSandboxPlatform | undefined {
	return platform === "win32" || platform === "linux" || platform === "darwin" ? platform : undefined;
}

function createPlatformCommandOperations(
	platform: NodeSandboxPlatform,
	options: NodeSandboxHostOptions,
): ForegroundCommandOperations {
	const resolveShell = options.resolveShell;
	// Windows 的沙盒宿主同样接受注入的 shell：用户选了 Git Bash 时，沙盒不该悄悄换回
	// PowerShell（那会让「沙盒里能跑」和「沙盒外能跑」用两种命令语言）。
	if (platform === "win32") {
		return createWindowsSandboxCommandOperations(options.windowsSandboxHostPath, resolveShell);
	}
	if (!resolveShell) throw new Error(`${platform} sandbox requires an injected shell resolver`);
	if (platform === "linux") {
		return createLinuxBubblewrapCommandOperations({
			bubblewrapPath: options.linuxBubblewrapPath,
			resolveShell,
			...(options.scope ? { scope: options.scope } : {}),
		});
	}
	return createMacosSeatbeltCommandOperations({
		sandboxExecPath: options.macosSandboxExecPath,
		resolveShell,
		...(options.scope ? { scope: options.scope } : {}),
	});
}
