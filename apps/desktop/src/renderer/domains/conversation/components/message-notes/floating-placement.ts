import type { NoteEditorPlacement } from "@shared/store/atoms";

export interface FloatingSize {
	readonly width: number;
	readonly height: number;
}
export interface FloatingPoint {
	readonly x: number;
	readonly y: number;
}

const EDGE = 8;
const GAP = 10;

/** 不让浮层离开可视区域；放不下时保住左上角，标题栏始终能抓到。 */
export function clampToViewport(point: FloatingPoint, size: FloatingSize, viewport: FloatingSize): FloatingPoint {
	return {
		x: Math.max(EDGE, Math.min(point.x, viewport.width - size.width - EDGE)),
		y: Math.max(EDGE, Math.min(point.y, viewport.height - size.height - EDGE)),
	};
}

/** 优先放在目标下方、其次上方；目标太高两边都放不下时放右侧，再不行贴着视口底部。 */
export function placeBeside(near: NoteEditorPlacement, size: FloatingSize, viewport: FloatingSize): FloatingPoint {
	const below = near.bottom + GAP;
	const above = near.top - GAP - size.height;
	if (below + size.height + EDGE <= viewport.height)
		return clampToViewport({ x: near.left, y: below }, size, viewport);
	if (above >= EDGE) return clampToViewport({ x: near.left, y: above }, size, viewport);
	const right = near.right + GAP;
	const x = right + size.width + EDGE <= viewport.width ? right : near.right - size.width;
	return clampToViewport({ x, y: viewport.height }, size, viewport);
}
