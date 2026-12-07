import { describe, expect, test } from "vitest";
import { TOOLTIP_ARROW_HEIGHT, TOOLTIP_ARROW_WIDTH, tooltipOutline } from "./tooltip-outline";

/** 把路径里的坐标都取出来，看形状占到哪里。 */
function points(path: string): [number, number][] {
	const numbers =
		path
			.replace(/A [\d.]+ [\d.]+ 0 0 [01]/g, "A")
			.match(/-?\d+(\.\d+)?/g)
			?.map(Number) ?? [];
	const out: [number, number][] = [];
	for (let i = 0; i + 1 < numbers.length; i += 2) out.push([numbers[i] ?? 0, numbers[i + 1] ?? 0]);
	return out;
}

const body = { width: 100, height: 28 };

describe("tooltipOutline", () => {
	test("above the trigger: the layer grows downward and the arrow tip sits centred below the body", () => {
		const outline = tooltipOutline(body, 10, "top");
		expect(outline).toMatchObject({ left: 0, top: 0, width: 100, height: 28 + TOOLTIP_ARROW_HEIGHT });
		const below = points(outline.path).filter(([, y]) => y > 28);
		expect(below.length).toBeGreaterThan(0);
		// 根部的小圆角略低于正文下沿，但不超出尖角的宽度；再往下就只剩尖端。
		for (const [x] of below) expect(Math.abs(x - 50)).toBeLessThanOrEqual(TOOLTIP_ARROW_WIDTH / 2);
		for (const [x] of below.filter(([, y]) => y > 30)) expect(Math.abs(x - 50)).toBeLessThanOrEqual(1.31);
		expect(Math.max(...points(outline.path).map(([, y]) => y))).toBe(28 + TOOLTIP_ARROW_HEIGHT);
	});

	test("flipped below the trigger: the layer starts above the body and the arrow points up", () => {
		const outline = tooltipOutline(body, 10, "bottom");
		expect(outline).toMatchObject({
			left: 0,
			top: -TOOLTIP_ARROW_HEIGHT,
			width: 100,
			height: 28 + TOOLTIP_ARROW_HEIGHT,
		});
		const above = points(outline.path).filter(([, y]) => y < TOOLTIP_ARROW_HEIGHT);
		for (const [x] of above.filter(([, y]) => y < 1)) expect(Math.abs(x - 50)).toBeLessThanOrEqual(1.31);
		expect(Math.min(...points(outline.path).map(([, y]) => y))).toBe(0);
	});

	test("left and right put the arrow on the side edge, centred vertically", () => {
		const left = tooltipOutline(body, 10, "left");
		expect(left).toMatchObject({ left: 0, width: 100 + TOOLTIP_ARROW_HEIGHT, height: 28 });
		const tipRight = points(left.path).filter(([x]) => x > 100);
		for (const [, y] of tipRight) expect(Math.abs(y - 14)).toBeLessThanOrEqual(1.31);

		const right = tooltipOutline(body, 10, "right");
		expect(right).toMatchObject({ left: -TOOLTIP_ARROW_HEIGHT, width: 100 + TOOLTIP_ARROW_HEIGHT });
		const tipLeft = points(right.path).filter(([x]) => x < TOOLTIP_ARROW_HEIGHT);
		for (const [, y] of tipLeft) expect(Math.abs(y - 14)).toBeLessThanOrEqual(1.31);
	});

	test("the arrow follows the trigger when the bubble is pushed, but never into a corner", () => {
		const tipX = (arrowAt: number) => {
			const deepest = points(tooltipOutline(body, 10, "top", arrowAt).path).filter(([, y]) => y > 30);
			return deepest.reduce((sum, [x]) => sum + x, 0) / deepest.length;
		};
		expect(tipX(80)).toBeCloseTo(80, 0);
		// 太靠边时停在圆角旁边：10 的圆角加半个尖角宽。
		expect(tipX(2)).toBeCloseTo(10 + TOOLTIP_ARROW_WIDTH / 2, 0);
		expect(tipX(99)).toBeCloseTo(100 - 10 - TOOLTIP_ARROW_WIDTH / 2, 0);
	});

	test("the corner radius never exceeds half the body, so a pill stays a pill", () => {
		const outline = tooltipOutline(body, 999, "top");
		expect(outline.path).toContain("A 14 14 0 0 1");
	});
});
