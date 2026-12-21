import type { SandboxPermissionCapability, SandboxPermissionRequest } from "@vetta/runtime-core/sandbox";
import { defineSessionExtensionFunction } from "@vetta/runtime-core/session-extensions";

export const CODING_AGENT_SANDBOX_AUTHORIZATION_EXTENSION_ID = "coding-agent.sandbox-authorization";

export type CodingAgentSandboxAuthorizationDecision = "deny" | "allow_once" | "allow_session";

/** 子代理没有自己的界面，它的审批记在父会话名下；origin 注明实际申请的子代理。 */
export interface CodingAgentSandboxAuthorizationOrigin {
	readonly kind: "subagent";
	readonly sessionId: string;
	readonly taskName: string;
}

export interface CodingAgentSandboxAuthorizationFunctionRequest {
	readonly requestId: string;
	/** 应当展示这条审批的会话；子代理的请求指向父会话。 */
	readonly sessionId: string;
	readonly origin?: CodingAgentSandboxAuthorizationOrigin;
	readonly title: string;
	readonly message: string;
	readonly toolName: string;
	readonly capability: SandboxPermissionCapability;
	readonly target: string;
	readonly resolvedTarget: string;
	readonly grantRoot?: string;
	readonly command?: string;
	readonly sensitive: boolean;
}

export interface CodingAgentSandboxAuthorizationPort {
	isAvailable(): boolean;
	request(
		sessionId: string,
		request: SandboxPermissionRequest,
		sensitive: boolean,
		signal: AbortSignal,
	): Promise<CodingAgentSandboxAuthorizationDecision>;
}

export const CODING_AGENT_SANDBOX_AUTHORIZATION_FUNCTION = defineSessionExtensionFunction<
	CodingAgentSandboxAuthorizationFunctionRequest,
	CodingAgentSandboxAuthorizationDecision
>(CODING_AGENT_SANDBOX_AUTHORIZATION_EXTENSION_ID, "request");
