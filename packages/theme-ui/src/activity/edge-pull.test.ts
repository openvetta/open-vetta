import { describe, expect, it } from "vitest";
import { type EdgePullState, edgePullProgress, edgePullStretch, moveEdgePull, startEdgePull } from "./edge-pull";

const bounds = { minWidth: 320, maxWidth: 800, enabled: true };

/** 依次应用 [位移, 时刻]。 */
function drag(width: number, moves: readonly (readonly [number, number])[], options = bounds): EdgePullState {
	return moves.reduce((state, [delta, now]) => moveEdgePull(state, delta, options, now), startEdgePull(width));
}

describe("edge pull", () => {
	it("stops at the maximum width when flung past it", () => {
		const flung = drag(500, [
			[600, 0],
			[200, 100],
		]);
		expect(flung.width).toBe(800);
		expect(edgePullProgress(flung)).toBeLessThan(1);
	});

	it("triggers when the pull continues after the pause", () => {
		const paused = drag(500, [[320, 0]]);
		const pulled = moveEdgePull(paused, 40, bounds, 400);
		expect(edgePullProgress(pulled)).toBeLessThan(1);
		expect(edgePullStretch(pulled)).toBeGreaterThan(edgePullStretch(paused));
		expect(edgePullProgress(moveEdgePull(pulled, 60, bounds, 450))).toBe(1);
	});

	it("gives the pull back before narrowing, and pauses again next time", () => {
		const pulled = drag(780, [
			[40, 0],
			[30, 300],
		]);
		expect(pulled).toMatchObject({ width: 800, pull: 50 });
		const returned = moveEdgePull(pulled, -70, bounds, 350);
		expect(returned).toEqual({ width: 780, pull: 0, reachedAt: null });
		expect(edgePullProgress(moveEdgePull(returned, 300, bounds, 900))).toBeLessThan(1);
	});

	it("only clamps when there is nothing to trigger", () => {
		expect(
			drag(
				500,
				[
					[900, 0],
					[900, 900],
					[-50, 910],
				],
				{ ...bounds, enabled: false },
			),
		).toMatchObject({
			width: 750,
			pull: 0,
		});
		expect(drag(500, [[-900, 0]]).width).toBe(320);
	});
});
