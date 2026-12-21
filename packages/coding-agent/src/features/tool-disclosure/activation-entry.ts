import type { ConversationDocument } from "@vetta/runtime-core";
import { selectConversationDocumentEntries } from "@vetta/runtime-core/conversation";
import type { ToolActivationSource } from "../../tool-policy/disclosure/contracts.js";
import { ToolActivationSequence } from "./activation-ledger.js";

/** One Conversation custom entry per activation that loaded at least one new tool. */
export const TOOL_ACTIVATION_ENTRY_TYPE = "tool_activation";

export interface ToolActivationEntryData {
	readonly version: 1;
	/** Newly loaded names, in load order; never empty. */
	readonly toolNames: readonly string[];
	readonly source: ToolActivationSource;
}

export interface ReplayedToolActivations {
	readonly ledger: ToolActivationSequence;
	/** The latest compaction on the active branch; a new one starts a new context window. */
	readonly compactionId: string | undefined;
}

/**
 * Loaded tool names along the active branch, in load order, with the context window they fall in.
 * Entries on abandoned branches do not count. The window starts after the last compaction and after
 * the tools a child Session inherited, which its first request already lists. Document order alone
 * decides it, so a resumed Session, a branch switch and a live compaction agree.
 */
export function replayToolActivations(document: ConversationDocument): ReplayedToolActivations {
	const ledger = new ToolActivationSequence();
	let compactionId: string | undefined;
	for (const entry of selectConversationDocumentEntries(document)) {
		if (entry.type === "compaction") {
			compactionId = entry.id;
			ledger.startWindow();
			continue;
		}
		if (entry.type !== "custom" || entry.customType !== TOOL_ACTIVATION_ENTRY_TYPE) continue;
		ledger.append(readToolNames(entry.data));
		if (readSourceKind(entry.data) === "inherited") ledger.startWindow();
	}
	return { ledger, compactionId };
}

function readToolNames(data: unknown): readonly string[] {
	if (typeof data !== "object" || data === null) return [];
	const toolNames = (data as { readonly toolNames?: unknown }).toolNames;
	if (!Array.isArray(toolNames)) return [];
	return toolNames.filter((name): name is string => typeof name === "string" && name.length > 0);
}

function readSourceKind(data: unknown): string | undefined {
	if (typeof data !== "object" || data === null) return undefined;
	const source = (data as { readonly source?: unknown }).source;
	if (typeof source !== "object" || source === null) return undefined;
	const kind = (source as { readonly kind?: unknown }).kind;
	return typeof kind === "string" ? kind : undefined;
}
