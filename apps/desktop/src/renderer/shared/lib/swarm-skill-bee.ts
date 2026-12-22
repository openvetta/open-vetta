import { type BeeKind, SWARM_COORDINATOR_COLOR, swarmWorkerColor } from "@vetta-org/theme-ui/swarm";
import { pixelBeeIconUrl } from "./pixel-bee-icon";

export interface SwarmSkillBee {
	readonly kind: BeeKind;
	readonly color: string;
}

/**
 * The bee a swarm skill wears (docs/swarm/swarm-skills.md): the built-in one is the queen in honey gold,
 * the user's are worker bees in their palette colour. Not a swarm skill: null.
 */
export function swarmSkillBee(skill: {
	readonly source: string;
	readonly swarm?: { readonly color: number };
}): SwarmSkillBee | null {
	if (!skill.swarm) return null;
	return skill.source === "builtin"
		? { kind: "queen", color: SWARM_COORDINATOR_COLOR }
		: { kind: "worker", color: swarmWorkerColor(skill.swarm.color) };
}

export function swarmSkillIconUrl(skill: {
	readonly source: string;
	readonly swarm?: { readonly color: number };
}): string | undefined {
	const bee = swarmSkillBee(skill);
	return bee ? pixelBeeIconUrl(bee.kind, bee.color) : undefined;
}
