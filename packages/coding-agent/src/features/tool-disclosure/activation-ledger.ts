import type { ToolActivationLedger } from "../../tool-policy/disclosure/contracts.js";

/**
 * Append-only record of loaded tool names; the first load of a name fixes its rank. The names before
 * `windowStart` were loaded before the current context window: a request lists them. Later ones are late.
 */
export class ToolActivationSequence implements ToolActivationLedger {
	private readonly names: string[] = [];
	private readonly ranks = new Map<string, number>();
	private windowStart = 0;

	static from(names: readonly string[], windowStart = 0): ToolActivationSequence {
		const sequence = new ToolActivationSequence();
		sequence.append(names);
		sequence.windowStart = Math.min(Math.max(0, windowStart), sequence.names.length);
		return sequence;
	}

	get sequence(): readonly string[] {
		return this.names;
	}

	rank(name: string): number | undefined {
		return this.ranks.get(name);
	}

	isLate(name: string): boolean {
		const rank = this.ranks.get(name);
		return rank !== undefined && rank >= this.windowStart;
	}

	/** Returns the names that were not loaded before, in the order given. */
	append(names: readonly string[]): readonly string[] {
		const added: string[] = [];
		for (const name of names) {
			if (this.ranks.has(name)) continue;
			this.ranks.set(name, this.names.length);
			this.names.push(name);
			added.push(name);
		}
		return added;
	}

	/** A new context window lists every tool loaded so far; only later loads are late. */
	startWindow(): void {
		this.windowStart = this.names.length;
	}
}
