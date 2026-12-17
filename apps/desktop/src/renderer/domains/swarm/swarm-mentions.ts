import type { AtPanelItem } from "@domains/conversation/components/AtPanel";
import { type InputSegment, segmentsToText } from "@shared/lib/input-tokens";
import type { CodingAgentSwarmView } from "@vetta/coding-agent/session-extensions";
import { PIXEL_BEE_DATA, swarmWorkerColor } from "@vetta-org/theme-ui/swarm";

/** Member tokens for workers carry this prefix, so a send can tell them from Team members. */
export const SWARM_MENTION_PREFIX = "swarm:";
export const SWARM_MENTION_KIND = "swarm-worker";

const avatarCache = new Map<string, string>();

/** A still worker bee in its colour, 16px in the @ panel; badges and motion are left out at that size. */
export function swarmBeeAvatar(colorIndex: number): string {
	const color = swarmWorkerColor(colorIndex);
	const cached = avatarCache.get(color);
	if (cached) return cached;
	const sprite = PIXEL_BEE_DATA.sprites.worker;
	const rects = PIXEL_BEE_DATA.paint.flatMap(({ layer, fill, opacity }) =>
		sprite[layer].map(
			([x, y, width, height]) =>
				`<rect x="${x}" y="${y}" width="${width}" height="${height}" fill="${fill === "body" ? color : fill}" fill-opacity="${opacity}"/>`,
		),
	);
	// Padded so the round avatar frame does not clip the wings.
	const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="-3 -3 24 24" shape-rendering="crispEdges">${rects.join("")}</svg>`;
	const url = `data:image/svg+xml,${encodeURIComponent(svg)}`;
	avatarCache.set(color, url);
	return url;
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
