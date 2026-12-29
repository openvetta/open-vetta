/**
 * 蜂巢模式渲染压测：真实的会话与活动面板组件 + 合成蜂群，在无头 Chromium 里测滚动、推送与切换的开销。
 * 用法：node apps/desktop/scripts/swarm-render.bench.mjs [结果.json]
 * 环境变量：VETTA_BENCH_PROFILE=<目录> 额外录制 CPU profile；VETTA_BENCH_ONLY=<场景名片段> 只跑部分场景。
 *   VETTA_BENCH_REF=<git 版本> 用那个版本的产品源码构建，得到改动前的对照数字。
 * 数字只用于同机对比；无头浏览器不含系统窗口合成的开销。
 */
import { execFileSync } from "node:child_process";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { dirname, extname, join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import tailwindcss from "@tailwindcss/vite";
import { build } from "vite";

const desktop = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const localRequire = createRequire(join(desktop, "package.json"));
const repoRequire = createRequire(join(desktop, "../../package.json"));
const { chromium } = createRequire(repoRequire.resolve("@playwright/cli/package.json"))("playwright");

const MIME = { ".css": "text/css", ".js": "text/javascript" };
const REPEATS = Number(process.env.VETTA_BENCH_REPEATS ?? 1);
const round = (value) => Number(value.toFixed(1));
const median = (values) => [...values].sort((a, b) => a - b)[Math.floor(values.length / 2)];

/** 页面脚本之前执行：渲染端只会读到空数据，事件一律不触发。 */
function stubHost() {
	const api = (path) =>
		new Proxy(() => {}, {
			get: (_target, key) => {
				if (typeof key === "symbol" || key === "then" || key === "hostAccess") return undefined;
				if (key === "initialState") return { preference: "zh", language: "zh" };
				if (key === "initialLanguage") return "zh";
				return api([...path, key]);
			},
			apply: () => {
				const name = path.at(-1) ?? "";
				if (/^on[A-Z]|^subscribe/.test(name)) return () => {};
				if (/^list|^get.*s$/.test(name)) return Promise.resolve([]);
				if (path.join(".") === "models.get") return Promise.resolve({ providers: {} });
				if (path.join(".") === "config.get") return Promise.resolve({});
				return new Promise(() => {});
			},
		});
	window.vetta = api([]);
	document.hasFocus = () => true;
}

const SCENARIOS = [
	{ name: "scroll/no-swarm", swarm: false, run: { ms: 3000, scroll: true } },
	{ name: "scroll/overview", swarm: true, mode: "overview", run: { ms: 3000, scroll: true, viewEvery: 250 } },
	{ name: "scroll/board", swarm: true, mode: "board", run: { ms: 3000, scroll: true, viewEvery: 250, postEvery: 2000 } },
	{ name: "still/animations", swarm: true, mode: "overview", run: { ms: 3000, scroll: false } },
	{ name: "still/overview", swarm: true, mode: "overview", run: { ms: 3000, scroll: false, viewEvery: 250 } },
	{ name: "still/board", swarm: true, mode: "board", run: { ms: 3000, scroll: false, viewEvery: 250 } },
	{ name: "still/hive", swarm: true, mode: "hive", run: { ms: 3000, scroll: false, viewEvery: 250 } },
];
const SWITCHES = [
	["mode", "overview", "board"],
	["mode", "board", "overview"],
	["mode", "overview", "hive"],
	["mode", "overview", "landings"],
	["tab", "todo", "swarm"],
];

/** 从某个 git 版本读取产品源码，不动工作区就能量出改动前后的差别；那个版本里没有的文件用当前的。 */
function sourcesAt(ref) {
	const repository = resolve(desktop, "../..");
	const changed = ref
		? new Set(execFileSync("git", ["diff", "--name-only", "--diff-filter=MD", ref], { cwd: repository, encoding: "utf8" }).split("\n"))
		: new Set();
	return {
		name: "vetta-bench-sources-at",
		enforce: "pre",
		load(id) {
			const path = relative(repository, id.split("?")[0]);
			if (!changed.has(path) || path.includes("/scripts/")) return null;
			return execFileSync("git", ["show", `${ref}:${path}`], { cwd: repository, encoding: "utf8" });
		},
	};
}

const directory = await mkdtemp(join(tmpdir(), "vetta-swarm-bench-"));
let browser;
let server;
try {
	await build({
		configFile: false,
		root: join(desktop, "src/renderer"),
		base: "./",
		logLevel: "error",
		plugins: [sourcesAt(process.env.VETTA_BENCH_REF), tailwindcss()],
		esbuild: { jsx: "automatic", target: "chrome138" },
		define: {
			"process.env.NODE_ENV": '"production"',
			"process.env.VETTA_CLOUD_ENABLED": '"false"',
			"process.env.VETTA_SHOW_UI_THEME": '""',
			"process.env.VETTA_SPEECH_INPUT_ENABLED": '"false"',
		},
		resolve: {
			alias: [
				{ find: "react-dom/client", replacement: localRequire.resolve("react-dom/profiling") },
				{ find: "@shared", replacement: join(desktop, "src/renderer/shared") },
				{ find: "@domains", replacement: join(desktop, "src/renderer/domains") },
				{ find: "@cloud", replacement: join(desktop, "src/renderer/cloud") },
				{ find: /^@\//, replacement: `${join(desktop, "src")}/` },
			],
		},
		worker: { format: "es" },
		build: {
			target: "chrome138",
			minify: false,
			outDir: directory,
			emptyOutDir: false,
			cssCodeSplit: false,
			lib: { entry: join(desktop, "scripts/swarm-render.bench.tsx"), formats: ["es"], fileName: "bench", cssFileName: "bench" },
		},
	});
	server = createServer(async (request, response) => {
		const { pathname } = new URL(request.url, "http://localhost");
		if (pathname === "/") {
			response.setHeader("Content-Type", "text/html");
			response.end('<!doctype html><link rel="stylesheet" href="/bench.css"><body style="background:#fff">');
			return;
		}
		const path = resolve(directory, `.${pathname}`);
		if (!path.startsWith(directory + sep)) return response.writeHead(403).end();
		try {
			const body = await readFile(path);
			response.setHeader("Content-Type", MIME[extname(path)] ?? "application/octet-stream");
			response.end(body);
		} catch {
			response.writeHead(404).end();
		}
	});
	await new Promise((ready) => server.listen(0, "127.0.0.1", ready));
	const origin = `http://127.0.0.1:${server.address().port}`;
	browser = await chromium.launch({
		channel: process.env.VETTA_TEST_BROWSER || undefined,
		args: ["--enable-gpu", ...(process.platform === "darwin" ? ["--use-angle=metal"] : [])],
	});
	const system = await browser.newBrowserCDPSession();
	const gpuTime = async () => {
		const { processInfo } = await system.send("SystemInfo.getProcessInfo");
		return processInfo.filter(({ type }) => type === "GPU").reduce((sum, { cpuTime }) => sum + cpuTime, 0);
	};

	const open = async (swarm, mode) => {
		const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2 });
		page.on("pageerror", (error) => console.error("[page]", error.message));
		await page.route("**/*", (route) => (route.request().url().startsWith(origin) ? route.continue() : route.abort()));
		await page.addInitScript(stubHost);
		await page.addInitScript((value) => localStorage.setItem("vetta-swarm-panel-mode", JSON.stringify(value)), mode ?? "overview");
		await page.goto(origin);
		await page.evaluate(async (options) => {
			window.bench = await import("/bench.js");
			await window.bench.mount(options);
		}, { swarm });
		const session = await page.context().newCDPSession(page);
		await session.send("Performance.enable");
		return { page, session };
	};
	const metrics = async (session) =>
		Object.fromEntries((await session.send("Performance.getMetrics")).metrics.map(({ name, value }) => [name, value]));

	const only = process.env.VETTA_BENCH_ONLY;
	const wanted = (name) => !only || name.includes(only);
	const scenarios = [];
	for (const scenario of SCENARIOS.filter(({ name }) => wanted(name))) {
		const samples = [];
		for (let repeat = 0; repeat < REPEATS; repeat++) {
			const { page, session } = await open(scenario.swarm, scenario.mode);
			const profile = process.env.VETTA_BENCH_PROFILE && repeat === 0;
			if (profile) {
				await session.send("Profiler.enable");
				await session.send("Profiler.start");
			}
			const [before, gpuBefore] = [await metrics(session), await gpuTime()];
			const frames = await page.evaluate((options) => window.bench.run(options), scenario.run);
			const [after, gpuAfter] = [await metrics(session), await gpuTime()];
			if (profile) {
				const { profile: data } = await session.send("Profiler.stop");
				await writeFile(join(resolve(process.env.VETTA_BENCH_PROFILE), `${scenario.name.replace("/", "-")}.cpuprofile`), JSON.stringify(data));
			}
			if (process.env.VETTA_BENCH_PROFILE && repeat === 0) {
				await page.screenshot({ path: join(resolve(process.env.VETTA_BENCH_PROFILE), `${scenario.name.replace("/", "-")}.png`) });
			}
			const seconds = after.Timestamp - before.Timestamp;
			const percent = (key) => ((after[key] - before[key]) / seconds) * 100;
			samples.push({
				main: percent("TaskDuration"),
				script: percent("ScriptDuration"),
				style: percent("RecalcStyleDuration"),
				layout: percent("LayoutDuration"),
				gpu: ((gpuAfter - gpuBefore) / seconds) * 100,
				...frames,
			});
			await page.close();
		}
		scenarios.push({
			name: scenario.name,
			...Object.fromEntries(Object.keys(samples[0]).map((key) => [key, round(median(samples.map((sample) => sample[key])))])),
		});
	}
	const switches = [];
	if (wanted("switch")) {
		const { page, session } = await open(true, "overview");
		for (const [kind, from, to] of SWITCHES) {
			if (kind === "tab") await page.evaluate(() => window.bench.setMode("board"));
			const times = [];
			const tasks = [];
			for (let repeat = 0; repeat < 8; repeat++) {
				const before = await metrics(session);
				times.push(await page.evaluate(([a, b, c]) => window.bench.interact(a, b, c), [kind, from, to]));
				tasks.push(((await metrics(session)).TaskDuration - before.TaskDuration) * 1000);
			}
			switches.push({ name: `${kind}: ${from} → ${to}`, first: round(times[0]), median: round(median(times)), max: round(Math.max(...times)), roundTripTask: round(median(tasks)) });
		}
		await page.close();
	}
	console.log("持续场景：main/script/style/layout/gpu 为单核百分比；p95/max 为帧间隔毫秒；commitMs 为 React 渲染总毫秒");
	console.table(scenarios);
	console.log("切换：从点击到画出新内容的毫秒数；roundTripTask 为来回一趟的主线程毫秒");
	console.table(switches);
	if (process.argv[2]) {
		await writeFile(resolve(process.argv[2]), `${JSON.stringify({ browser: browser.version(), scenarios, switches }, null, 2)}\n`);
	}
} finally {
	await browser?.close();
	if (server) await new Promise((closed) => server.close(closed));
	await rm(directory, { recursive: true, force: true });
}
