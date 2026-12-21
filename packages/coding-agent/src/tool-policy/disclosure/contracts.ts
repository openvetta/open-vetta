import type { ToolProxy } from "@vetta/ai";
import type { RuntimeToolDefinition } from "@vetta/runtime-core/kernel";

/** `progressive` sends only the always-loaded tools in full; `full` sends every eligible tool. */
export type ToolDisclosureMode = "progressive" | "full";

/** Who contributed a tool. Decides whether it is always loaded and which index group it joins. */
export type ToolOrigin =
	| { readonly kind: "builtin" }
	| { readonly kind: "session" }
	| { readonly kind: "extension" }
	| { readonly kind: "plugin"; readonly pluginId: string }
	| { readonly kind: "mcp"; readonly server: string };

export interface ToolIndexEntry {
	readonly name: string;
	readonly origin: ToolOrigin;
	/** First sentence of the description, at most 120 characters. */
	readonly summary: string;
	/** Required input fields in schema order. */
	readonly requiredParams: readonly string[];
	/** The full description; search scores against it, the index never renders it. */
	readonly description: string;
}

/** What a load announcement needs of a tool; a full `RuntimeToolDefinition` qualifies. */
export type ToolDefinitionSummary = Pick<RuntimeToolDefinition, "name" | "description" | "inputSchema">;

/**
 * Append-only and deduplicated; the first activation of a name fixes its rank. The ledger also knows
 * where the current context window starts: tools loaded before it are listed, the rest are late.
 */
export interface ToolActivationLedger {
	readonly sequence: readonly string[];
	rank(name: string): number | undefined;
	/** Loaded inside the current context window: it runs, but a request never lists it. */
	isLate(name: string): boolean;
}

export type ToolActivationSource =
	| { readonly kind: "search"; readonly query: string }
	| { readonly kind: "call" }
	| { readonly kind: "skill"; readonly skill: string }
	| { readonly kind: "inherited"; readonly parentSessionId: string }
	| { readonly kind: "goal"; readonly goalId: string };

export interface ToolDisclosurePartition {
	/** Tools sent to the provider, with the projected `modelOrder` that fixes their send order. */
	readonly listed: ReadonlyMap<string, RuntimeToolDefinition>;
	/**
	 * Tools loaded inside the current context window, in load order. They run like listed tools, but a
	 * request never sends them: the model learns their definitions from the history.
	 */
	readonly late: ReadonlyMap<string, RuntimeToolDefinition>;
	/** Executable but never sent: a stand-in for each deferred tool not loaded yet, so a call by name loads it. */
	readonly unlisted: ReadonlyMap<string, RuntimeToolDefinition>;
	/** Set whenever tools are deferred: how the model reaches a late tool, and the answer to a call it cannot decode. */
	readonly proxy?: {
		readonly definition: ToolProxy;
		readonly fallback: RuntimeToolDefinition;
	};
	/** Eligible tools that are not always loaded, sorted; empty in `full` mode. Never depends on the ledger. */
	readonly index: readonly ToolIndexEntry[];
}
