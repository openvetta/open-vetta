import type { InputSegment } from "@shared/lib/input-tokens";

export interface SwarmSkillToken {
	readonly name: string;
	readonly alias?: string;
	readonly icon?: string;
}

interface SearchableSwarm {
	readonly name: string;
	readonly label: string;
	readonly description: string;
}

/** Matches what a row shows, plus the skill name typed after `/`. */
export function matchesSwarmQuery(option: SearchableSwarm, query: string): boolean {
	const normalized = query.trim().toLowerCase();
	return [option.name, option.label, option.description].some((text) => text.toLowerCase().includes(normalized));
}

/** The first swarm skill the draft invokes, or null. */
export function swarmSkillInDraft(segments: readonly InputSegment[], swarmNames: ReadonlySet<string>): string | null {
	for (const segment of segments) {
		if (segment.kind === "skill" && swarmNames.has(segment.name)) return segment.name;
	}
	return null;
}

/**
 * The draft with `skill` as its only swarm skill, in front of what the user typed; null takes swarm skills out.
 * The space after a removed token goes with it, so switching back and forth does not pile up blanks.
 */
export function withSwarmSkill(
	segments: readonly InputSegment[],
	swarmNames: ReadonlySet<string>,
	skill: SwarmSkillToken | null,
): InputSegment[] {
	const rest: InputSegment[] = [];
	let removed = false;
	for (const segment of segments) {
		if (segment.kind === "skill" && swarmNames.has(segment.name)) {
			removed = true;
			continue;
		}
		if (removed && segment.kind === "text") {
			const text = segment.text.replace(/^ /, "");
			if (text) rest.push({ ...segment, text });
		} else {
			rest.push(segment);
		}
		removed = false;
	}
	if (!skill) return rest;
	const token: InputSegment = {
		kind: "skill",
		name: skill.name,
		...(skill.alias ? { alias: skill.alias } : {}),
		...(skill.icon ? { icon: skill.icon } : {}),
	};
	const [first, ...others] = rest;
	return first?.kind === "text"
		? [token, { ...first, text: ` ${first.text}` }, ...others]
		: [token, { kind: "text", text: " " }, ...rest];
}
