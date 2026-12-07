import type { RuntimeToolDefinition } from "@vetta/runtime-core/kernel";
import { isAlwaysLoaded } from "./always-loaded-tools.js";
import type {
	ToolActivationLedger,
	ToolDisclosureMode,
	ToolDisclosurePartition,
	ToolIndexEntry,
	ToolOrigin,
} from "./contracts.js";
import { buildToolIndex } from "./tool-index.js";
import { TOOL_SEARCH_TOOL_NAME } from "./tool-search-name.js";

/** Always-loaded tools without a declared order follow every ordered one, in contribution order. */
const UNORDERED_ALWAYS_LOADED_BASE = 50_000;
/** Loaded tools follow every always-loaded tool, in load order, so a load only appends. */
const LOADED_TOOL_BASE = 100_000;

export interface ToolDisclosureInput {
	readonly mode: ToolDisclosureMode;
	readonly eligible: ReadonlyMap<string, RuntimeToolDefinition>;
	readonly originOf: (name: string) => ToolOrigin;
	readonly ledger: ToolActivationLedger;
}

/**
 * The single decision point: which eligible tools are sent, and which are only indexed. Pure.
 * Every sent tool carries a `modelOrder` derived from (eligible set, ledger) alone, so a request is a
 * deterministic function of both and loading a tool appends it after everything sent before.
 */
export function partitionToolSurface(
	input: ToolDisclosureInput & {
		readonly createToolSearch: (index: readonly ToolIndexEntry[]) => RuntimeToolDefinition;
		readonly createStub: (tool: RuntimeToolDefinition) => RuntimeToolDefinition;
	},
): ToolDisclosurePartition {
	const unlisted = new Map<string, RuntimeToolDefinition>();
	if (input.mode === "full") return { listed: input.eligible, unlisted, index: [] };
	const index = buildToolIndex(input.eligible, input.originOf);
	if (index.length === 0) return { listed: input.eligible, unlisted, index };
	const deferred = new Set(index.map(({ name }) => name));
	const listed = new Map<string, RuntimeToolDefinition>();
	let contributionIndex = 0;
	for (const [name, tool] of input.eligible) {
		const position = contributionIndex++;
		if (!deferred.has(name)) {
			listed.set(
				name,
				tool.modelOrder === undefined ? withModelOrder(tool, UNORDERED_ALWAYS_LOADED_BASE + position) : tool,
			);
			continue;
		}
		const rank = input.ledger.rank(name);
		if (rank === undefined) unlisted.set(name, input.createStub(tool));
		else listed.set(name, withModelOrder(tool, LOADED_TOOL_BASE + rank));
	}
	listed.set(TOOL_SEARCH_TOOL_NAME, input.createToolSearch(index));
	return { listed, unlisted, index };
}

/** Names a request carries for an eligible name list, in send order, `tool_search` included. */
export function selectListedToolNames(
	input: Omit<ToolDisclosureInput, "eligible"> & { readonly eligibleNames: readonly string[] },
): readonly string[] {
	if (input.mode === "full") return input.eligibleNames;
	const alwaysLoaded = input.eligibleNames.filter((name) => isAlwaysLoaded(name, input.originOf(name)));
	if (alwaysLoaded.length === input.eligibleNames.length) return input.eligibleNames;
	const loaded = input.eligibleNames
		.filter((name) => !alwaysLoaded.includes(name) && input.ledger.rank(name) !== undefined)
		.sort((left, right) => (input.ledger.rank(left) ?? 0) - (input.ledger.rank(right) ?? 0));
	return [...alwaysLoaded, TOOL_SEARCH_TOOL_NAME, ...loaded];
}

function withModelOrder(tool: RuntimeToolDefinition, modelOrder: number): RuntimeToolDefinition {
	return { ...tool, modelOrder };
}
