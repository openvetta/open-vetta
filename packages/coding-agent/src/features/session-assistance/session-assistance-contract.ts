import { defineSessionExtensionEndpoint } from "@vetta/runtime-core/session-extensions";

export const CODING_AGENT_SESSION_ASSISTANCE_EXTENSION_ID = "coding-agent.session-assistance";

export type CodingAgentSessionAssistanceOperation = "title.generate" | "next-prompts.generate" | "branch-name.generate";

export interface CodingAgentSessionAssistancePreference {
	readonly modelKey: string;
	readonly reasoning?: string;
}

export type CodingAgentSessionAssistancePreferenceReader = (
	operation: CodingAgentSessionAssistanceOperation,
) => Promise<CodingAgentSessionAssistancePreference | undefined>;

export interface CodingAgentSessionTitleRequest {
	readonly userText: string;
	readonly assistantText: string;
}

export const CODING_AGENT_SESSION_TITLE_GENERATE = defineSessionExtensionEndpoint<
	CodingAgentSessionTitleRequest,
	string | null
>(CODING_AGENT_SESSION_ASSISTANCE_EXTENSION_ID, "title.generate");

export const CODING_AGENT_NEXT_PROMPT_SUGGESTIONS = defineSessionExtensionEndpoint<
	{ readonly conversation: string },
	readonly string[]
>(CODING_AGENT_SESSION_ASSISTANCE_EXTENSION_ID, "next-prompts.generate");

/** 由第一条消息给 worktree 的分支起名：返回 `fix-login-timeout` 这样的英文短横线串，起不出时为 null。 */
export const CODING_AGENT_BRANCH_NAME_GENERATE = defineSessionExtensionEndpoint<
	{ readonly userText: string },
	string | null
>(CODING_AGENT_SESSION_ASSISTANCE_EXTENSION_ID, "branch-name.generate");
