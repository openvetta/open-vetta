import type {
	SandboxCommandEscalation,
	SandboxPathCapability,
	SandboxPermissionRequest,
} from "@vetta/runtime-core/sandbox";
import { defineSessionExtensionFunction } from "@vetta/runtime-core/session-extensions";

export const CODING_AGENT_SANDBOX_AUTHORIZATION_EXTENSION_ID = "coding-agent.sandbox-authorization";

export type CodingAgentSandboxAuthorizationDecision = "deny" | "allow_once" | "allow_session";

/** 子代理没有自己的界面，它的审批记在父会话名下；origin 注明实际申请的子代理。 */
export interface CodingAgentSandboxAuthorizationOrigin {
	readonly kind: "subagent";
	readonly sessionId: string;
	readonly taskName: string;
}

interface CodingAgentSandboxAuthorizationFunctionRequestBase {
	readonly requestId: string;
	/** 应当展示这条审批的会话；子代理的请求指向父会话。 */
	readonly sessionId: string;
	readonly origin?: CodingAgentSandboxAuthorizationOrigin;
	readonly title: string;
	readonly message: string;
	readonly toolName: string;
	/** 为 true 时只能本次允许，不提供「本会话允许」。 */
	readonly sensitive: boolean;
}

export interface CodingAgentSandboxPathAuthorizationFunctionRequest
	extends CodingAgentSandboxAuthorizationFunctionRequestBase {
	readonly capability: SandboxPathCapability;
	readonly target: string;
	readonly resolvedTarget: string;
	readonly grantRoot?: string;
	readonly command?: string;
}

/** 命令工具为一条命令申请 network / unsandboxed（ADR-0178）。 */
export interface CodingAgentSandboxEscalationAuthorizationFunctionRequest
	extends CodingAgentSandboxAuthorizationFunctionRequestBase {
	readonly capability: SandboxCommandEscalation;
	readonly command: string;
	readonly cwd: string;
	readonly justification: string;
	/** unsandboxed 的「本会话允许」只对这个程序生效；没有值时只能本次允许。 */
	readonly program?: string;
}

export type CodingAgentSandboxAuthorizationFunctionRequest =
	| CodingAgentSandboxPathAuthorizationFunctionRequest
	| CodingAgentSandboxEscalationAuthorizationFunctionRequest;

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
