import type { CodingAgentSandboxAuthorizationFunctionRequest } from "@vetta/coding-agent/function-extensions";
import type { TFunction } from "i18next";

export interface SandboxGrantPrompt {
	readonly title: string;
	readonly message: string;
}

/** 权限抽屉里展示的标题与正文；子代理发起的请求先说明是谁在申请。 */
export function formatSandboxGrantPrompt(
	request: CodingAgentSandboxAuthorizationFunctionRequest,
	t: TFunction<"chat">,
): SandboxGrantPrompt {
	const origin = request.origin
		? t("sandboxPermission.fromSubagent", { taskName: request.origin.taskName })
		: undefined;
	return {
		title: request.title,
		message: origin ? `${origin}\n${request.message}` : request.message,
	};
}
