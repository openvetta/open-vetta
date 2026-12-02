import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const stylesCss = readFileSync(join(import.meta.dirname, "styles.css"), "utf8");

function ruleBody(selector: string): string {
	const start = stylesCss.indexOf(`${selector} {`);
	expect(start, `missing rule for ${selector}`).toBeGreaterThanOrEqual(0);
	return stylesCss.slice(start, stylesCss.indexOf("}", start));
}

/**
 * 毛玻璃窗口每出一帧都要整窗重合成。流式期间的装饰动效要么由 live-animations 挂同相位的
 * steps() 合成器动画，要么干脆只随内容更新变化，不能再各自逐帧插值。
 */
describe("streaming-time animations stay low-rate", () => {
	it("tool-call shimmer text has no animation of its own; the host animates it in lockstep", () => {
		const body = ruleBody(".tool-call-shimmer-text");
		expect(body).not.toMatch(/animation\s*:/);
		expect(stylesCss).not.toContain("@keyframes tool-call-text-breathe");
	});

	it("streaming chunks dim the newest phrases instead of running a fade-in animation", () => {
		expect(stylesCss).not.toContain("@keyframes streaming-chunk-fade");
		expect(stylesCss).not.toMatch(/\.streaming-chunk \{[^}]*animation/);
		const tiers = [1, 2, 3, 4].map((age) => {
			const match = ruleBody(`.markdown-streaming-tail .streaming-chunk-age-${age}`).match(/opacity:\s*([\d.]+);/);
			return Number(match?.[1]);
		});
		// 越新越暗，逐级变亮；每级跳变要小，10Hz 下大跳变看上去就是掉帧。
		const steps = [...tiers, 1].slice(1).map((value, index) => value - tiers[index]);
		for (const step of steps) {
			expect(step).toBeGreaterThan(0);
			expect(step).toBeLessThanOrEqual(0.16);
		}
	});

	it("only the one-off settle transition is stepped, and streaming tiers never transition", () => {
		expect(ruleBody(".markdown-body:not(.markdown-streaming-tail) .streaming-chunk")).toMatch(
			/transition:\s*opacity \d+ms steps\(\d+/,
		);
		expect(stylesCss).not.toMatch(/\.markdown-streaming-tail \.streaming-chunk[^{]*\{[^}]*transition/);
	});
});
