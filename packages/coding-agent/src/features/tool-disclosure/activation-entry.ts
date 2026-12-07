import type { ConversationDocument } from "@vetta/runtime-core";
import { selectConversationDocumentEntries } from "@vetta/runtime-core/conversation";
import type { ToolActivationSource } from "../../tool-policy/disclosure/contracts.js";

/** One Conversation custom entry per activation that loaded at least one new tool. */
export const TOOL_ACTIVATION_ENTRY_TYPE = "tool_activation";

export interface ToolActivationEntryData {
	readonly version: 1;
	/** Newly loaded names, in load order; never empty. */
	readonly toolNames: readonly string[];
	readonly source: ToolActivationSource;
}

/** Loaded tool names along the active branch, in load order. Entries on abandoned branches do not count. */
export function replayToolActivations(document: ConversationDocument): readonly string[] {
	const names: string[] = [];
	for (const entry of selectConversationDocumentEntries(document)) {
		if (entry.type !== "custom" || entry.customType !== TOOL_ACTIVATION_ENTRY_TYPE) continue;
		names.push(...readToolNames(entry.data));
	}
	return names;
}

function readToolNames(data: unknown): readonly string[] {
	if (typeof data !== "object" || data === null) return [];
	const toolNames = (data as { readonly toolNames?: unknown }).toolNames;
	if (!Array.isArray(toolNames)) return [];
	return toolNames.filter((name): name is string => typeof name === "string" && name.length > 0);
}
