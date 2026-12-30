/**
 * 把面板拖到最宽之后继续拖的手感：先停住，再继续拉一段才触发。
 *
 * 停住的一小段时间里，多出来的位移只算到 `HOLD_PULL`：一把拉到头的惯性不会误触发，
 * 停顿之后仍在往外拉才算数。往回拖先退掉多拉的部分，再开始变窄。
 */
const HOLD_MS = 240;
const HOLD_PULL = 24;
/** 拉过这么多就触发。 */
const COMMIT_PULL = 96;
/** 越界时面板最多跟着伸出去多少，越拉越紧。 */
const MAX_STRETCH = 18;
const STRETCH_SOFTNESS = 48;

export interface EdgePullState {
	readonly width: number;
	/** 超出最大宽度后又拉了多少。 */
	readonly pull: number;
	/** 碰到最大宽度的时刻；没碰到为 null。 */
	readonly reachedAt: number | null;
}

export interface EdgePullBounds {
	readonly minWidth: number;
	readonly maxWidth: number;
	/** 继续拉有没有动作；没有时只是停在最大宽度。 */
	readonly enabled: boolean;
}

export function startEdgePull(width: number): EdgePullState {
	return { width, pull: 0, reachedAt: null };
}

export function moveEdgePull(
	state: EdgePullState,
	delta: number,
	{ minWidth, maxWidth, enabled }: EdgePullBounds,
	now: number,
): EdgePullState {
	const raw = state.width + state.pull + delta;
	if (raw <= maxWidth || !enabled) {
		return startEdgePull(Math.min(maxWidth, Math.max(minWidth, raw)));
	}
	const reachedAt = state.reachedAt ?? now;
	const pull = raw - maxWidth;
	return { width: maxWidth, pull: now - reachedAt < HOLD_MS ? Math.min(pull, HOLD_PULL) : pull, reachedAt };
}

/** 0–1，到 1 即触发。 */
export function edgePullProgress({ pull }: EdgePullState): number {
	return Math.min(1, pull / COMMIT_PULL);
}

export function edgePullStretch({ pull }: EdgePullState): number {
	return MAX_STRETCH * (1 - Math.exp(-pull / STRETCH_SOFTNESS));
}
