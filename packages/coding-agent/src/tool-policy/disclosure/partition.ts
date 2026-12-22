import type { ToolProxy } from "@vetta/ai";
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
import { TOOL_PROXY } from "./tool-proxy.js";
import { TOOL_SEARCH_TOOL_NAME } from "./tool-search-name.js";

/** Always-loaded tools without a declared order follow every ordered one, in contribution order. */
const UNORDERED_ALWAYS_LOADED_BASE = 50_000;
/** Loaded tools follow every always-loaded tool, in load order. */
const LOADED_TOOL_BASE = 100_000;

export interface ToolDisclosureInput {
	readonly mode: ToolDisclosureMode;
	readonly eligible: ReadonlyMap<string, RuntimeToolDefinition>;
	readonly originOf: (name: string) => ToolOrigin;
	readonly ledger: ToolActivationLedger;
}

/**
 * The single decision point: which eligible tools are sent, which only run, and which are only
 * indexed. Pure. Every tool carries a `modelOrder` derived from (eligible set, ledger) alone, so a
 * request is a deterministic function of both. A tool loaded inside the current context window joins
 * `late`, not `listed`, so loading it leaves the request's tool list as it was.
 */
export function partitionToolSurface(
	input: ToolDisclosureInput & {
		readonly createToolSearch: (index: readonly ToolIndexEntry[]) => RuntimeToolDefinition;
		readonly createStub: (tool: RuntimeToolDefinition) => RuntimeToolDefinition;
		readonly createProxyFallback: (proxy: ToolProxy) => RuntimeToolDefinition;
	},
): ToolDisclosurePartition {
	const unlisted = new Map<string, RuntimeToolDefinition>();
	const late = new Map<string, RuntimeToolDefinition>();
	if (input.mode === "full") return { listed: input.eligible, late, unlisted, index: [] };
	const index = buildToolIndex(input.eligible, input.originOf);
	if (index.length === 0) return { listed: input.eligible, late, unlisted, index };
	const deferred = new Set(index.map(({ name }) => name));
	const listed = new Map<string, RuntimeToolDefinition>();
	const lateByRank: Array<{ readonly rank: number; readonly tool: RuntimeToolDefinition }> = [];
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
		else if (input.ledger.isLate(name))
			lateByRank.push({ rank, tool: withModelOrder(tool, LOADED_TOOL_BASE + rank) });
		else listed.set(name, withModelOrder(tool, LOADED_TOOL_BASE + rank));
	}
	for (const { tool } of lateByRank.sort((left, right) => left.rank - right.rank)) late.set(tool.name, tool);
	listed.set(TOOL_SEARCH_TOOL_NAME, input.createToolSearch(index));
	return {
		listed,
		late,
		unlisted,
		index,
		proxy: { definition: TOOL_PROXY, fallback: input.createProxyFallback(TOOL_PROXY) },
	};
}

/**
 * Names the model can call for an eligible name list, `tool_search` included: the always-loaded tools,
 * then every loaded tool in load order, whether or not a request lists it.
 */
export function selectActiveToolNames(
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
