import type { ToolActivationLedger } from "../../tool-policy/disclosure/contracts.js";

/** Append-only record of loaded tool names; the first load of a name fixes its rank. */
export class ToolActivationSequence implements ToolActivationLedger {
	private readonly names: string[] = [];
	private readonly ranks = new Map<string, number>();

	static from(names: readonly string[]): ToolActivationSequence {
		const sequence = new ToolActivationSequence();
		sequence.append(names);
		return sequence;
	}

	get sequence(): readonly string[] {
		return this.names;
	}

	rank(name: string): number | undefined {
		return this.ranks.get(name);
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
}
