import type { ToolIndexEntry } from "./contracts.js";
import { compareCodeUnits, originLabel } from "./tool-index.js";

const SELECT_PREFIX = "select:";
const MAX_SELECTED = 20;

export type ToolSearchQuery =
	| { readonly kind: "select"; readonly names: readonly string[] }
	| { readonly kind: "keywords"; readonly terms: readonly string[] };

/** `select:a,b` names tools exactly; anything else is space- or comma-separated keywords. */
export function parseToolSearchQuery(query: string): ToolSearchQuery {
	const trimmed = query.trim();
	if (trimmed.toLowerCase().startsWith(SELECT_PREFIX)) {
		const names = trimmed
			.slice(SELECT_PREFIX.length)
			.split(/[\s,]+/)
			.filter((name) => name.length > 0);
		return { kind: "select", names: [...new Set(names)].slice(0, MAX_SELECTED) };
	}
	return {
		kind: "keywords",
		terms: trimmed
			.toLowerCase()
			.split(/[\s,]+/)
			.filter((term) => term.length > 0),
	};
}

/** Rank index entries for keywords: a name hit scores 3, an origin hit 2, a description hit 1. */
export function scoreToolIndex(
	terms: readonly string[],
	entries: readonly ToolIndexEntry[],
): readonly ToolIndexEntry[] {
	if (terms.length === 0) return [];
	const scored: Array<{ entry: ToolIndexEntry; score: number }> = [];
	for (const entry of entries) {
		const name = entry.name.toLowerCase();
		const origin = originLabel(entry.origin).toLowerCase();
		const description = entry.description.toLowerCase();
		let score = 0;
		for (const term of terms) {
			if (name.includes(term)) score += 3;
			if (origin.includes(term)) score += 2;
			if (description.includes(term)) score += 1;
		}
		if (score > 0) scored.push({ entry, score });
	}
	scored.sort((left, right) => right.score - left.score || compareCodeUnits(left.entry.name, right.entry.name));
	return scored.map(({ entry }) => entry);
}
