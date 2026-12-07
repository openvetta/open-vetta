import { defineSessionExtensionService, type SessionExtensionDefinition } from "@vetta/runtime-core/session-extensions";
import {
	CodingAgentToolDisclosureRuntime,
	type CodingAgentToolDisclosureRuntimeOptions,
} from "./tool-disclosure-runtime.js";

const CODING_AGENT_TOOL_DISCLOSURE_EXTENSION_ID = "coding-agent.tool-disclosure";

export const CODING_AGENT_TOOL_DISCLOSURE_RUNTIME = defineSessionExtensionService<CodingAgentToolDisclosureRuntime>(
	CODING_AGENT_TOOL_DISCLOSURE_EXTENSION_ID,
	"runtime",
);

/** Owns the Session's loaded-tool ledger and keeps it in the Conversation document. */
export function createCodingAgentToolDisclosureSessionExtension(
	options: Omit<CodingAgentToolDisclosureRuntimeOptions, "createId" | "now">,
): SessionExtensionDefinition {
	return {
		id: CODING_AGENT_TOOL_DISCLOSURE_EXTENSION_ID,
		create(context) {
			const runtime = new CodingAgentToolDisclosureRuntime({
				...options,
				createId: context.createId,
				now: () => context.clock.now(),
			});
			return {
				contributions: [
					{ kind: "service", token: CODING_AGENT_TOOL_DISCLOSURE_RUNTIME, value: runtime },
					{
						kind: "document-participant",
						participant: {
							initialize: (document, documentContext) => runtime.initialize(document, documentContext),
							onDocumentChanged: (document) => runtime.onDocumentChanged(document),
						},
					},
				],
				async dispose() {
					await runtime.flush();
				},
			};
		},
	};
}
