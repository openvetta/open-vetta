/**
 * 多会话运行时的持续占用：侧边栏有若干会话在跑、当前会话空闲或正在输出，统计每秒出帧数与各进程 CPU。
 * 用法：node apps/desktop/scripts/running-sessions.bench.mjs [结果.json]
 * 环境变量：VETTA_BENCH_REF、VETTA_BENCH_REPEATS、VETTA_BENCH_ONLY 同蜂巢压测；VETTA_BENCH_SHOTS=<目录> 每个场景截一张图；VETTA_BENCH_ANIMATIONS=1 列出正在播放的动画。
 * 数字只用于同机对比；无头浏览器不含系统窗口合成的开销，真实窗口里每多出一帧还要再付一次整窗合成。
 */
import { writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { median, round, withBench } from "./render-bench-harness.mjs";

const REPEATS = Number(process.env.VETTA_BENCH_REPEATS ?? 3);
const MEASURE_MS = 3000;
const only = process.env.VETTA_BENCH_ONLY;
const SCENARIOS = [
	{ name: "idle", running: 0 },
	{ name: "background/1", running: 1 },
	{ name: "background/8", running: 8 },
	{ name: "streaming", running: 1, stream: true },
	{ name: "streaming+8", running: 8, stream: true },
].filter(({ name }) => !only || name.includes(only));

await withBench("scripts/running-sessions.bench.tsx", async ({ browser, open }) => {
	const system = await browser.newBrowserCDPSession();
	const cpu = async () => {
		const { processInfo } = await system.send("SystemInfo.getProcessInfo");
		const of = (type) => processInfo.filter((entry) => entry.type === type).reduce((sum, { cpuTime }) => sum + cpuTime, 0);
		return { renderer: of("renderer"), gpu: of("GPU"), browser: of("browser") };
	};
	const { page } = await open({ swarm: false });
	const samples = new Map(SCENARIOS.map(({ name }) => [name, []]));
	for (let repeat = 0; repeat < REPEATS; repeat++) {
		for (const scenario of SCENARIOS) {
			await page.evaluate((count) => window.bench.setRunning(count), scenario.running);
			if (scenario.stream) await page.evaluate(() => window.bench.startStream());
			await page.waitForTimeout(1200);
			const before = await cpu();
			const start = performance.now();
			await page.waitForTimeout(MEASURE_MS);
			const after = await cpu();
			const seconds = (performance.now() - start) / 1000;
			if (repeat === 0 && process.env.VETTA_BENCH_ANIMATIONS) {
				const running = await page.evaluate(() =>
					document
						.getAnimations()
						.filter((animation) => animation.playState === "running")
						.map((animation) => {
							const { easing, duration, iterations } = animation.effect.getComputedTiming();
							const { target, pseudoElement } = animation.effect;
							return [animation.animationName ?? animation.constructor.name, `${target?.className?.baseVal ?? target?.className}${pseudoElement ?? ""}`.slice(0, 90), easing, duration, iterations].join(" | ");
						}),
				);
				console.log(`[${scenario.name}] ${running.length} 个动画`, running);
			}
			if (repeat === 0 && process.env.VETTA_BENCH_SHOTS) {
				await page.screenshot({ path: join(resolve(process.env.VETTA_BENCH_SHOTS), `${scenario.name.replace("/", "-")}.png`) });
			}
			// 录 trace 有额外开销，所以出帧数另取一秒，不和 CPU 一起量。
			await browser.startTracing(page, { categories: ["viz", "disabled-by-default-devtools.timeline"] });
			await page.waitForTimeout(1000);
			const { traceEvents } = JSON.parse(await browser.stopTracing());
			const count = (name) => traceEvents.filter((event) => event.name === name && event.ph === "X").length;
			samples.get(scenario.name).push({
				frames: count("Display::DrawAndSwap"),
				renderer: ((after.renderer - before.renderer) / seconds) * 100,
				gpu: ((after.gpu - before.gpu) / seconds) * 100,
				browser: ((after.browser - before.browser) / seconds) * 100,
			});
			if (scenario.stream) await page.evaluate(() => window.bench.stopStream());
			await page.waitForTimeout(300);
		}
	}
	const results = SCENARIOS.map(({ name }) => {
		const rows = samples.get(name);
		return { name, ...Object.fromEntries(Object.keys(rows[0]).map((key) => [key, round(median(rows.map((row) => row[key])))])) };
	});
	console.log("frames 为每秒出帧数，其余为各进程占单核的百分比");
	console.table(results);
	if (process.argv[2]) await writeFile(resolve(process.argv[2]), `${JSON.stringify({ browser: browser.version(), results }, null, 2)}\n`);
});
