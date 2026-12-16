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

/** Append-only and deduplicated; the first activation of a name fixes its rank. */
export interface ToolActivationLedger {
	readonly sequence: readonly string[];
	rank(name: string): number | undefined;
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
	/** Executable but never sent: a stand-in for each deferred tool not loaded yet, so a call by name loads it. */
	readonly unlisted: ReadonlyMap<string, RuntimeToolDefinition>;
	/** Eligible tools that are not always loaded, sorted; empty in `full` mode. Never depends on the ledger. */
	readonly index: readonly ToolIndexEntry[];
}
