import { type BeeKind, PIXEL_BEE_DATA } from "@vetta-org/theme-ui/swarm";

const iconCache = new Map<string, string>();

/**
 * A still pixel bee as an image URL, for places that take an icon string (the @ panel, the / panel,
 * skill chips). No badge and no motion: at 16–20px only the colour reads.
 */
export function pixelBeeIconUrl(kind: BeeKind, color: string): string {
	const key = `${kind}:${color}`;
	const cached = iconCache.get(key);
	if (cached) return cached;
	const sprite = PIXEL_BEE_DATA.sprites[kind];
	const rects = PIXEL_BEE_DATA.paint.flatMap(({ layer, fill, opacity }) =>
		sprite[layer].map(
			([x, y, width, height]) =>
				`<rect x="${x}" y="${y}" width="${width}" height="${height}" fill="${fill === "body" ? color : fill}" fill-opacity="${opacity}"/>`,
		),
	);
	// Padded so a round avatar frame does not clip the wings.
	const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="-3 -3 24 24" shape-rendering="crispEdges">${rects.join("")}</svg>`;
	const url = `data:image/svg+xml,${encodeURIComponent(svg)}`;
	iconCache.set(key, url);
	return url;
}
