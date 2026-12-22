import type { AtPanelItem } from "@domains/conversation/components/AtPanel";
import { type InputSegment, segmentsToText } from "@shared/lib/input-tokens";
import { pixelBeeIconUrl } from "@shared/lib/pixel-bee-icon";
import type { CodingAgentSwarmView } from "@vetta/coding-agent/session-extensions";
import { swarmWorkerColor } from "@vetta-org/theme-ui/swarm";

/** Member tokens for workers carry this prefix, so a send can tell them from Team members. */
export const SWARM_MENTION_PREFIX = "swarm:";
export const SWARM_MENTION_KIND = "swarm-worker";

/** A still worker bee in its colour, 16px in the @ panel. */
export function swarmBeeAvatar(colorIndex: number): string {
	return pixelBeeIconUrl("worker", swarmWorkerColor(colorIndex));
}

/** Workers the user can message directly: every worker that has not retired, in spawn order. */
export function swarmMentionItems(view: CodingAgentSwarmView | null): AtPanelItem[] {
	if (!view || view.phase.kind === "ended") return [];
	return view.members
		.filter((member) => member.state.kind !== "retired")
		.sort((a, b) => a.colorIndex - b.colorIndex)
		.map((member) => ({
			kind: SWARM_MENTION_KIND,
			id: `${SWARM_MENTION_PREFIX}${member.name}`,
			name: `@${member.name}`,
			insertText: `@${member.name} `,
			avatar: swarmBeeAvatar(member.colorIndex),
			...(member.title ? { meta: member.title } : {}),
			keywords: [member.name, ...(member.title ? [member.title] : [])],
		}));
}

/**
 * A draft that names a worker goes to that worker, not the coordinator. The message is everything
 * else in the draft; the first worker named decides where it goes.
 */
export function readSwarmDirective(
	segments: readonly InputSegment[],
): { readonly worker: string; readonly text: string } | null {
	const token = segments.find(
		(segment): segment is Extract<InputSegment, { kind: "member" }> =>
			segment.kind === "member" && segment.memberId.startsWith(SWARM_MENTION_PREFIX),
	);
	if (!token) return null;
	const text = segmentsToText(segments.filter((segment) => segment !== token)).trim();
	return { worker: token.memberId.slice(SWARM_MENTION_PREFIX.length), text };
}
