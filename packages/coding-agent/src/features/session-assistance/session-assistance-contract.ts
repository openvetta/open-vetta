import { defineSessionExtensionEndpoint } from "@vetta/runtime-core/session-extensions";

export const CODING_AGENT_SESSION_ASSISTANCE_EXTENSION_ID = "coding-agent.session-assistance";

export type CodingAgentSessionAssistanceOperation = "title.generate" | "next-prompts.generate";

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
	/** 协调会话不执行 Team 的用户轮次，由 Team 提供有效的会话档位。 */
	readonly sessionReasoning?: string;
}

export const CODING_AGENT_SESSION_TITLE_GENERATE = defineSessionExtensionEndpoint<
	CodingAgentSessionTitleRequest,
	string | null
>(CODING_AGENT_SESSION_ASSISTANCE_EXTENSION_ID, "title.generate");

export const CODING_AGENT_NEXT_PROMPT_SUGGESTIONS = defineSessionExtensionEndpoint<
	{ readonly conversation: string },
	readonly string[]
>(CODING_AGENT_SESSION_ASSISTANCE_EXTENSION_ID, "next-prompts.generate");
