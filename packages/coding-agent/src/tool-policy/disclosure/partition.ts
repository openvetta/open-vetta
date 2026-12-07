import type { RuntimeToolDefinition } from "@vetta/runtime-core/kernel";
import type {
	ToolActivationLedger,
	ToolDisclosureMode,
	ToolDisclosurePartition,
	ToolIndexEntry,
	ToolOrigin,
} from "./contracts.js";

export const TOOL_SEARCH_TOOL_NAME = "tool_search";

/** Deferral starts only once more MCP tools than this are eligible. */
export const MCP_DEFERRAL_THRESHOLD = 15;

export interface ToolDisclosureInput {
	readonly mode: ToolDisclosureMode;
	readonly eligible: ReadonlyMap<string, RuntimeToolDefinition>;
	readonly originOf: (name: string) => ToolOrigin;
	readonly ledger: ToolActivationLedger;
}

/** The single decision point: which eligible tools are sent, and which are only indexed. Pure. */
export function partitionToolSurface(
	input: ToolDisclosureInput & {
		readonly createToolSearch: (index: readonly ToolIndexEntry[]) => RuntimeToolDefinition;
	},
): ToolDisclosurePartition {
	const index = buildToolIndex(input);
	if (index.length === 0) return { listed: input.eligible, index };
	const listed = new Map<string, RuntimeToolDefinition>();
	for (const [name, tool] of input.eligible) {
		if (isListed(name, input)) listed.set(name, tool);
	}
	listed.set(TOOL_SEARCH_TOOL_NAME, input.createToolSearch(index));
	return { listed, index };
}

/** Names the provider receives for an eligible name list, `tool_search` included. */
export function selectListedToolNames(
	input: Omit<ToolDisclosureInput, "eligible"> & { readonly eligibleNames: readonly string[] },
): readonly string[] {
	const deferrable = input.eligibleNames.filter((name) => isDeferrable(name, input));
	if (!defersAny(input.mode, deferrable.length)) return input.eligibleNames;
	return [...input.eligibleNames.filter((name) => isListed(name, input)), TOOL_SEARCH_TOOL_NAME];
}

/** Eligible tools that may be deferred, whether or not they are loaded already. Ignores the ledger. */
export function buildToolIndex(
	input: Pick<ToolDisclosureInput, "mode" | "eligible" | "originOf">,
): readonly ToolIndexEntry[] {
	const entries: ToolIndexEntry[] = [];
	for (const [name, tool] of input.eligible) {
		const origin = input.originOf(name);
		if (isDeferrableOrigin(origin)) entries.push({ name, origin, description: tool.description });
	}
	return defersAny(input.mode, entries.length) ? entries : [];
}

function isListed(name: string, input: Pick<ToolDisclosureInput, "originOf" | "ledger">): boolean {
	return !isDeferrable(name, input) || input.ledger.rank(name) !== undefined;
}

function isDeferrable(name: string, input: Pick<ToolDisclosureInput, "originOf">): boolean {
	return isDeferrableOrigin(input.originOf(name));
}

function isDeferrableOrigin(origin: ToolOrigin): boolean {
	return origin.kind === "mcp";
}

function defersAny(mode: ToolDisclosureMode, deferrableCount: number): boolean {
	return mode === "progressive" && deferrableCount > MCP_DEFERRAL_THRESHOLD;
}
