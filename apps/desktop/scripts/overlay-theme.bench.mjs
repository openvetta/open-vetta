/**
 * 首次打开启动器、切换明暗的压测：真实会话页上触发一次，统计随后一秒内的帧间隔与主线程、GPU 耗时。
 * 用法：node apps/desktop/scripts/overlay-theme.bench.mjs [结果.json]
 * 环境变量：VETTA_BENCH_REF、VETTA_BENCH_REPEATS、VETTA_BENCH_CPU 同拖动面板压测；VETTA_BENCH_TRACE=<目录> 录制 trace。
 * 数字只用于同机对比；无头浏览器不含系统窗口合成的开销。
 */
import { writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { median, round, withBench } from "./render-bench-harness.mjs";

const REPEATS = Number(process.env.VETTA_BENCH_REPEATS ?? 3);
const CPU = Number(process.env.VETTA_BENCH_CPU ?? 1);
const WINDOW_MS = 1000;
const STEPS = [
	{ name: "menu/first", act: () => window.bench.openMenu(true), after: () => window.bench.openMenu(false) },
	{ name: "menu/again", act: () => window.bench.openMenu(true), after: () => window.bench.openMenu(false) },
	{ name: "theme/light", act: () => window.bench.switchMode("light") },
	{ name: "theme/dark", act: () => window.bench.switchMode("dark") },
];

await withBench("scripts/overlay-theme.bench.tsx", async ({ browser, open, metrics, gpuTime }) => {
	const samples = new Map(STEPS.map(({ name }) => [name, []]));
	for (let repeat = 0; repeat < REPEATS; repeat++) {
		const { page, session } = await open({ swarm: false }, (target) =>
			target.exposeFunction("flipNative", (mode) => target.emulateMedia({ colorScheme: mode === "light" ? "light" : "dark" })),
		);
		await page.waitForTimeout(1000);
		await session.send("Emulation.setCPUThrottlingRate", { rate: CPU });
		for (const step of STEPS) {
			const trace = process.env.VETTA_BENCH_TRACE && repeat === 0;
			if (trace) await browser.startTracing(page, { categories: ["devtools.timeline", "disabled-by-default-devtools.timeline", "cc", "viz"] });
			const [before, gpuBefore] = [await metrics(session), await gpuTime()];
			await page.evaluate(() => window.bench.startFrames());
			await page.evaluate(step.act);
			await page.waitForTimeout(WINDOW_MS);
			const frames = await page.evaluate(() => window.bench.stopFrames());
			const [after, gpuAfter] = [await metrics(session), await gpuTime()];
			if (trace) await writeFile(join(resolve(process.env.VETTA_BENCH_TRACE), `${step.name.replace("/", "-")}.trace.json`), await browser.stopTracing());
			const total = (key) => (after[key] - before[key]) * 1000;
			const reveal = step.name.startsWith("theme") ? await page.evaluate(() => window.bench.revealStats()) : { revealMax: 0, dropped: 0 };
			samples.get(step.name).push({
				...frames,
				...reveal,
				task: total("TaskDuration"),
				script: total("ScriptDuration"),
				style: total("RecalcStyleDuration"),
				layout: total("LayoutDuration"),
				gpu: (gpuAfter - gpuBefore) * 1000,
			});
			if (step.after) await page.evaluate(step.after);
			await page.waitForTimeout(700);
		}
		await page.close();
	}
	const results = STEPS.map(({ name }) => {
		const rows = samples.get(name);
		return { name, ...Object.fromEntries(Object.keys(rows[0]).map((key) => [key, round(median(rows.map((row) => row[key])))])) };
	});
	console.log(`CPU 降速 ${CPU} 倍；p50/p95/max 为帧间隔毫秒，revealMax/dropped 只看圆形揭示播放期间，其余为 ${WINDOW_MS}ms 内的合计毫秒`);
	console.table(results);
	if (process.argv[2]) await writeFile(resolve(process.argv[2]), `${JSON.stringify({ browser: browser.version(), cpu: CPU, results }, null, 2)}\n`);
});
