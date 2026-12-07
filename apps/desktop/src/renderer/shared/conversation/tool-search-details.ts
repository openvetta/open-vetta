/** Tools a `tool_search` call loaded, read from the result `details` (progressive tool disclosure). */
export interface ToolSearchLoadedDetails {
	readonly kind: "loaded";
	readonly query: string;
	readonly activated: readonly { readonly name: string; readonly summary: string }[];
	readonly alreadyActive: readonly string[];
}

/** A deferred tool was called before it was loaded: it is loaded now and the call did not run. */
export interface ToolNotLoadedDetails {
	readonly kind: "not_loaded";
	readonly toolName: string;
}

export type ToolSearchUiDetails = ToolSearchLoadedDetails | ToolNotLoadedDetails;

/** Reads the two disclosure shapes; anything else (including a malformed shape) yields undefined. */
export function parseToolSearchDetails(details: Record<string, unknown>): ToolSearchUiDetails | undefined {
	if (details.kind === "tool_not_loaded") {
		return typeof details.toolName === "string" && details.toolName.length > 0
			? { kind: "not_loaded", toolName: details.toolName }
			: undefined;
	}
	if (!Array.isArray(details.activated) || typeof details.query !== "string") return undefined;
	const activated = details.activated.flatMap((item) => {
		if (typeof item !== "object" || item === null) return [];
		const record = item as Record<string, unknown>;
		if (typeof record.name !== "string" || record.name.length === 0) return [];
		return [{ name: record.name, summary: typeof record.summary === "string" ? record.summary : "" }];
	});
	const alreadyActive = Array.isArray(details.alreadyActive)
		? details.alreadyActive.filter((name): name is string => typeof name === "string")
		: [];
	return { kind: "loaded", query: details.query, activated, alreadyActive };
}
