import type { ToolIndexEntry } from "./contracts.js";

/** Rank index entries for a keyword query: a name hit outweighs a description hit. */
export function scoreToolIndex(query: string, entries: readonly ToolIndexEntry[]): readonly ToolIndexEntry[] {
	const terms = query
		.toLowerCase()
		.split(/[\s,]+/)
		.filter((term) => term.length > 0);
	if (terms.length === 0) return [];
	const scored: Array<{ entry: ToolIndexEntry; score: number }> = [];
	for (const entry of entries) {
		const name = entry.name.toLowerCase();
		const description = entry.description.toLowerCase();
		let score = 0;
		for (const term of terms) {
			if (name.includes(term)) score += 3;
			if (description.includes(term)) score += 1;
		}
		if (score > 0) scored.push({ entry, score });
	}
	scored.sort((left, right) => right.score - left.score || left.entry.name.localeCompare(right.entry.name));
	return scored.map(({ entry }) => entry);
}
