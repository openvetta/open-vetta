#!/usr/bin/env node
/**
 * 手机端插件视图宿主页面（ADR-0173）的冒烟验证：用真实的第三方插件，在无头 Chromium 与 WebKit 里
 * 按原生壳的方式驱动 dist/plugin-view-host/，断言消息桥的行为并截图。
 *
 *   bun run build:plugin-view-host
 *   node scripts/plugin-view-host-smoke.mjs [<插件版本目录>] [--browser chromium|webkit|all] [--out <截图目录>]
 *
 * 插件版本目录默认是 ~/.vetta/plugins/vetta-generative-ui/versions/<最新>，里面要有 plugin.json。
 * 页面与插件文件由同一个本地服务器按 ADR 的 URL 布局提供：/host/<v>/ 与 /plugins/<id>/<revision>/。
 * iOS 的入口是 window.webkit.messageHandlers.vettaHost，Android 的是 window.VettaHostAndroid（JSON 字符串），
 * 默认 WebKit 用前者、Chromium 用后者，各自覆盖真实平台用的那一条路。
 */
import assert from "node:assert/strict";
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync } from "node:fs";
import { createServer } from "node:http";
import { createRequire } from "node:module";
import { homedir, tmpdir } from "node:os";
import { extname, join, resolve, sep } from "node:path";
import { parseArgs } from "node:util";

const desktopRoot = resolve(import.meta.dirname, "..");
const repoRequire = createRequire(join(desktopRoot, "..", "..", "package.json"));
const { chromium, webkit } = createRequire(repoRequire.resolve("@playwright/cli/package.json"))("playwright");

const { values: options, positionals } = parseArgs({
	allowPositionals: true,
	options: {
		host: { type: "string", default: join(desktopRoot, "dist", "plugin-view-host") },
		out: { type: "string", default: join(tmpdir(), "vetta-plugin-view-host-smoke") },
		browser: { type: "string", default: "all" },
		transport: { type: "string" },
	},
});

function defaultPluginDir() {
	const versions = join(homedir(), ".vetta", "plugins", "vetta-generative-ui", "versions");
	const latest = existsSync(versions) ? readdirSync(versions).sort().at(-1) : undefined;
	if (!latest) throw new Error(`no plugin version dir given and none found in ${versions}`);
	return join(versions, latest);
}

const pluginDir = resolve(positionals[0] ?? defaultPluginDir());
const hostDir = resolve(options.host);
const outDir = resolve(options.out);
mkdirSync(outDir, { recursive: true });
if (!existsSync(join(hostDir, "index.html"))) {
	throw new Error(`${hostDir}/index.html is missing: run "bun run build:plugin-view-host" first`);
}

// ---------- 插件清单 → RemotePluginBundle ----------

function readBundle(dir) {
	const manifest = JSON.parse(readFileSync(join(dir, "plugin.json"), "utf8"));
	const localesDir = join(dir, "locales");
	const locales = existsSync(localesDir)
		? Object.fromEntries(
				readdirSync(localesDir)
					.filter((file) => file.endsWith(".json"))
					.map((file) => [file.replace(/\.json$/u, ""), `locales/${file}`]),
			)
		: {};
	return {
		id: manifest.id,
		version: manifest.version,
		revision: manifest.version,
		remoteName: manifest.moduleFederation.remoteName,
		expose: manifest.moduleFederation.expose,
		entry: manifest.entry,
		styles: manifest.styles ?? [],
		locales,
		defaultLocale: manifest.defaultLocale ?? "en",
		permissions: manifest.permissions ?? [],
	};
}

const bundle = readBundle(pluginDir);

// ---------- 本地服务器 ----------

const CONTENT_TYPES = {
	".html": "text/html; charset=utf-8",
	".js": "text/javascript; charset=utf-8",
	".mjs": "text/javascript; charset=utf-8",
	".css": "text/css; charset=utf-8",
	".json": "application/json; charset=utf-8",
	".svg": "image/svg+xml",
	".png": "image/png",
	".wasm": "application/wasm",
};

async function startServer(mounts) {
	const requests = [];
	const server = createServer((request, response) => {
		const url = new URL(request.url ?? "/", "http://localhost");
		requests.push(url.pathname);
		for (const { prefix, dir } of mounts) {
			if (!url.pathname.startsWith(prefix)) continue;
			const file = resolve(dir, decodeURIComponent(url.pathname.slice(prefix.length)));
			if (file !== dir && !file.startsWith(dir + sep)) break;
			if (!existsSync(file) || !statSync(file).isFile()) break;
			response.writeHead(200, {
				"content-type": CONTENT_TYPES[extname(file)] ?? "application/octet-stream",
				"cache-control": "no-store",
			});
			response.end(readFileSync(file));
			return;
		}
		response.writeHead(404).end("not found");
	});
	await new Promise((done) => server.listen(0, "127.0.0.1", done));
	return {
		origin: `http://127.0.0.1:${server.address().port}`,
		requests,
		close: () => new Promise((done) => server.close(done)),
	};
}

// ---------- 用来渲染的工具调用 ----------

const FORM_VALUES_TOOL_CALL_ID = "call_render_ui_1";

const renderUiArgs = {
	title: "Kyoto trip planner",
	description: "Tell me a few things and I will draft the plan.",
	blocks: [
		{
			type: "stats",
			items: [
				{ label: "Budget", value: "$2,400", delta: "+8.2%", trend: "up" },
				{ label: "Days", value: 7, hint: "incl. travel" },
			],
		},
		{
			type: "chart",
			chartType: "bar",
			title: "Spend by category",
			data: {
				labels: ["Flights", "Hotel", "Food", "Transit", "Fun"],
				datasets: [{ label: "USD", data: [820, 760, 410, 120, 290] }],
			},
		},
		{
			type: "table",
			columns: [
				{ key: "day", label: "Day" },
				{ key: "plan", label: "Plan" },
				{ key: "cost", label: "Cost", align: "right" },
			],
			rows: [
				{ day: "Mon", plan: "Fushimi Inari at sunrise", cost: "$0" },
				{ day: "Tue", plan: "Arashiyama bamboo grove", cost: "$35" },
			],
		},
		{
			type: "form",
			title: "Preferences",
			columns: 2,
			fields: [
				{ name: "destination", label: "Destination", kind: "text", required: true, placeholder: "Kyoto" },
				{
					name: "style",
					label: "Travel style",
					kind: "select",
					defaultValue: "balanced",
					options: [
						{ label: "Relaxed", value: "relaxed" },
						{ label: "Balanced", value: "balanced" },
						{ label: "Packed", value: "packed" },
					],
				},
				{ name: "days", label: "Days", kind: "slider", min: 1, max: 14, step: 1, defaultValue: 7 },
				{ name: "indoor", label: "Prefer indoor activities", kind: "switch" },
				{ name: "notes", label: "Notes", kind: "textarea", placeholder: "Anything else?" },
			],
			submitLabel: "Plan it",
		},
		{ type: "actions", buttons: [{ label: "Make it cheaper", prompt: "Make it cheaper", variant: "secondary" }] },
	],
};

const renderHtmlArgs = {
	title: "Tip calculator",
	html: `<div class="vg-stack">
  <label class="vg-label" for="bill">Bill</label>
  <input id="bill" class="vg-input" type="number" value="84" />
  <div class="vg-row">
    <span class="vg-badge">18%</span><span class="vg-badge">20%</span><span class="vg-badge">25%</span>
  </div>
  <div class="vg-card"><div class="vg-stat"><div class="vg-stat-label">Total</div><div class="vg-stat-value" id="total">$99.12</div></div></div>
  <button id="send" class="vg-btn vg-btn-primary" onclick="window.vetta.sendPrompt('Split the bill between 3 people')">Ask Vetta to split</button>
</div>`,
};

const toolCallOf = (toolName, args, extra = {}) => ({
	toolCallId: extra.toolCallId ?? `call_${toolName}_1`,
	toolName,
	args,
	status: "success",
	result: JSON.stringify({ ok: true, rendered: true }),
	...extra,
});

// ---------- 假的原生壳 ----------

const NATIVE_REPLIES = {
	"storage.readFile": () => null,
	"storage.list": () => [],
	"storage.writeFile": (args) => ({ revision: "r1", changedPaths: [args[0]] }),
};

async function openNativeView(browser, { origin, transport }) {
	const context = await browser.newContext({
		viewport: { width: 390, height: 844 },
		deviceScaleFactor: 2,
		isMobile: true,
		hasTouch: true,
		locale: "en-US",
	});
	const page = await context.newPage();
	const messages = [];
	const consoleProblems = [];
	page.on("pageerror", (error) => consoleProblems.push(`pageerror: ${error.message}`));
	page.on("console", (message) => {
		if (message.type() === "error") consoleProblems.push(`console.error: ${message.text()}`);
	});

	const reply = (payload) =>
		setImmediate(() => void page.evaluate((message) => window.__vettaHost.receive(message), payload).catch(() => undefined));
	await page.exposeBinding("__vettaNativePost", (_source, raw) => {
		const message = typeof raw === "string" ? JSON.parse(raw) : raw;
		messages.push(message);
		if (message.type === "call") {
			const handler = NATIVE_REPLIES[message.method];
			if (handler) reply({ type: "reply", id: message.id, ok: true, value: handler(message.args) });
			else reply({ type: "reply", id: message.id, ok: false, error: { message: `unexpected ${message.method}` } });
		} else if (message.type === "sendPrompt") {
			reply({ type: "reply", id: message.id, ok: true, value: { status: "sent" } });
		}
	});
	await page.addInitScript((kind) => {
		if (kind === "ios") {
			Object.defineProperty(window, "webkit", {
				configurable: true,
				value: { messageHandlers: { vettaHost: { postMessage: (message) => window.__vettaNativePost(message) } } },
			});
		} else {
			window.VettaHostAndroid = { postMessage: (json) => window.__vettaNativePost(json) };
		}
	}, transport);

	const view = {
		page,
		messages,
		consoleProblems,
		async open() {
			await page.goto(`${origin}/host/smoke/index.html`);
			await view.waitFor((m) => m.type === "ready", "ready");
		},
		async render(toolCall, { mode = "light", locale = "en", view: bundleOverride = bundle } = {}) {
			await page.evaluate((message) => window.__vettaHost.receive(message), {
				type: "render",
				view: bundleOverride,
				toolCall,
				locale,
				mode,
			});
		},
		async waitFor(predicate, label, timeout = 20_000) {
			const started = Date.now();
			for (;;) {
				const found = messages.find(predicate);
				if (found) return found;
				// 页面已经报了失败，而等的又不是失败：不必等到超时，直接带上原因退出。
				const failed = messages.find((m) => m.type === "failed");
				if (failed) throw new Error(`the page reported failed while waiting for ${label}: ${failed.message}`);
				if (Date.now() - started > timeout) {
					throw new Error(`timed out waiting for ${label}; got ${JSON.stringify(messages.map((m) => m.type))}`);
				}
				await page.waitForTimeout(50);
			}
		},
		/** 等页面不再报新的 size（图表、iframe 是异步长高的），再按最后一次高度截图，与原生让 WebView 跟随 size 的效果一致。 */
		async screenshot(name) {
			let seen = -1;
			for (let quietSince = Date.now(); Date.now() - quietSince < 600; await page.waitForTimeout(100)) {
				const count = messages.filter((m) => m.type === "size").length;
				if (count !== seen) {
					seen = count;
					quietSince = Date.now();
				}
			}
			const height = Math.min(Math.max(messages.findLast((m) => m.type === "size")?.height ?? 200, 40), 4000);
			await page.setViewportSize({ width: 390, height });
			await page.waitForTimeout(250);
			const path = join(outDir, `${name}.png`);
			await page.screenshot({ path });
			return path;
		},
		close: () => context.close(),
	};
	return view;
}

// ---------- 场景 ----------

const log = (text) => console.log(text);

async function checkRenderUi(browserName, browser, server, transport) {
	const view = await openNativeView(browser, { origin: server.origin, transport });
	const tag = `${browserName}-${transport}`;
	try {
		await view.open();
		const { page, messages } = view;
		const manifestRequests = () => server.requests.filter((p) => p.endsWith("/mf-manifest.json")).length;

		const toolCall = toolCallOf("render_ui", renderUiArgs, { toolCallId: FORM_VALUES_TOOL_CALL_ID });
		await view.render(toolCall, { mode: "light" });
		const size = await view.waitFor((m) => m.type === "size" && m.height > 200, "size > 200 for render_ui");
		await page.getByRole("heading", { name: "Kyoto trip planner" }).waitFor({ state: "visible", timeout: 20_000 });
		await page.locator("canvas").first().waitFor({ state: "visible", timeout: 20_000 });
		assert.ok(messages.findIndex((m) => m.type === "ready") < messages.findIndex((m) => m.type === "size"), "ready precedes size");
		assert.equal(await page.evaluate(() => document.documentElement.dataset.mode), "light");
		const visible = await page.evaluate(() => {
			const root = document.querySelector('[data-vetta-plugin-root="vetta-generative-ui"]');
			const rect = root?.firstElementChild?.getBoundingClientRect();
			return { text: root?.textContent?.length ?? 0, height: rect?.height ?? 0 };
		});
		assert.ok(visible.text > 100 && visible.height > 200, `view has visible content: ${JSON.stringify(visible)}`);

		// 表单挂载时读存储：应当发出 call，参数原样、pluginId 对。
		const read = await view.waitFor((m) => m.type === "call" && m.method === "storage.readFile", "storage.readFile call");
		assert.equal(read.pluginId, bundle.id);
		assert.deepEqual(read.args, [`interactions/${FORM_VALUES_TOOL_CALL_ID}.json`, "utf8"]);
		assert.match(read.id, /^p\d+$/u);
		const manifestAfterFirstRender = manifestRequests();
		log(`  [${tag}] light render_ui: size=${size.height} px, storage.readFile call ok`);
		const light = await view.screenshot(`${tag}-render_ui-light`);

		// 提交表单 → sendPrompt，回复后再写存储。
		await page.getByLabel("Destination").fill("Kyoto");
		// Radix 下拉经 portal 挂在 body 上，触屏点开、点选都要走通。
		await page.getByRole("combobox", { name: "Travel style" }).tap();
		await page.getByRole("option", { name: "Packed" }).tap();
		await page.getByRole("button", { name: "Plan it" }).tap();
		const prompt = await view.waitFor((m) => m.type === "sendPrompt", "sendPrompt after form submit");
		assert.match(prompt.text, /Kyoto/u);
		assert.match(prompt.text, /Packed/u, "the option chosen in the dropdown is part of the submission");
		assert.match(prompt.id, /^p\d+$/u);
		const write = await view.waitFor((m) => m.type === "call" && m.method === "storage.writeFile", "storage.writeFile call");
		assert.equal(write.args[0], `interactions/${FORM_VALUES_TOOL_CALL_ID}.json`);
		await page.getByText("Submitted").waitFor({ state: "visible", timeout: 10_000 });
		log(`  [${tag}] form submit -> sendPrompt ${JSON.stringify(prompt.text.slice(0, 60))}, then storage.writeFile`);
		await view.screenshot(`${tag}-render_ui-light-submitted`);

		// 深色：只重发 props，不重新激活插件。
		await view.render(toolCall, { mode: "dark", locale: "zh" });
		await page.waitForFunction(() => document.documentElement.dataset.mode === "dark");
		await page.getByRole("heading", { name: "Kyoto trip planner" }).waitFor({ state: "visible" });
		assert.equal(manifestRequests(), manifestAfterFirstRender, "a repeated render does not activate the plugin again");
		const dark = await view.screenshot(`${tag}-render_ui-dark`);
		log(`  [${tag}] dark re-render did not re-activate (no new plugin entry request)`);

		// 生成中的占位（pending）也要能画出来。
		await view.render(toolCallOf("render_ui", {}, { toolCallId: "call_pending", status: "pending", result: undefined }), { mode: "light" });
		await page.getByText("Building the view").waitFor({ state: "visible", timeout: 10_000 });
		await view.screenshot(`${tag}-render_ui-pending`);

		assert.deepEqual(messages.filter((m) => m.type === "failed"), [], "no failed message");
		assert.deepEqual(view.consoleProblems, [], "no page errors");
		return { light, dark };
	} finally {
		await view.close();
	}
}

async function checkRenderHtml(browserName, browser, server, transport) {
	const view = await openNativeView(browser, { origin: server.origin, transport });
	const tag = `${browserName}-${transport}`;
	try {
		await view.open();
		const { page, messages } = view;
		await view.render(toolCallOf("render_html", renderHtmlArgs), { mode: "light" });
		await view.waitFor((m) => m.type === "size" && m.height > 200, "size > 200 for render_html");
		const frame = page.frameLocator("iframe");
		await frame.locator("#total").waitFor({ state: "visible", timeout: 20_000 });
		await view.screenshot(`${tag}-render_html-light`);

		// iframe 里的 window.vetta.sendPrompt → 插件自己的确认条 → 发送。
		await frame.locator("#send").tap();
		await page.getByRole("button", { name: "Send", exact: true }).tap();
		const prompt = await view.waitFor((m) => m.type === "sendPrompt", "sendPrompt from the html view");
		assert.equal(prompt.text, "Split the bill between 3 people");
		log(`  [${tag}] render_html light: iframe visible, window.vetta.sendPrompt -> sendPrompt ok`);

		await view.render(toolCallOf("render_html", renderHtmlArgs), { mode: "dark" });
		await page.waitForFunction(() => document.documentElement.dataset.mode === "dark");
		await frame.locator("#total").waitFor({ state: "visible" });
		await page.waitForTimeout(400);
		await view.screenshot(`${tag}-render_html-dark`);

		assert.deepEqual(messages.filter((m) => m.type === "failed"), [], "no failed message");
		assert.deepEqual(view.consoleProblems, [], "no page errors");
	} finally {
		await view.close();
	}
}

async function checkFailures(browserName, browser, server, transport) {
	const tag = `${browserName}-${transport}`;
	const unknownTool = await openNativeView(browser, { origin: server.origin, transport });
	try {
		await unknownTool.open();
		await unknownTool.render(toolCallOf("not_a_registered_tool", {}));
		const failed = await unknownTool.waitFor((m) => m.type === "failed", "failed for an unregistered tool");
		assert.match(failed.message, /not_a_registered_tool/u);
	} finally {
		await unknownTool.close();
	}
	const missing = await openNativeView(browser, { origin: server.origin, transport });
	try {
		await missing.open();
		await missing.render(toolCallOf("render_ui", renderUiArgs), { view: { ...bundle, revision: "does-not-exist" } });
		const failed = await missing.waitFor((m) => m.type === "failed", "failed for an unreachable plugin");
		assert.match(failed.message, /not fetchable/u);
		log(`  [${tag}] failure paths post failed: ${JSON.stringify(failed.message.slice(0, 70))}`);
	} finally {
		await missing.close();
	}
}

const engines = { chromium: [chromium, "android"], webkit: [webkit, "ios"] };
const selected = options.browser === "all" ? Object.keys(engines) : options.browser.split(",");

const server = await startServer([
	{ prefix: "/host/smoke/", dir: hostDir },
	{ prefix: `/plugins/${encodeURIComponent(bundle.id)}/${encodeURIComponent(bundle.revision)}/`, dir: pluginDir },
]);
let failures = 0;
try {
	for (const name of selected) {
		const [engine, defaultTransport] = engines[name] ?? [];
		if (!engine) throw new Error(`unknown browser ${name}`);
		const transport = options.transport ?? defaultTransport;
		const browser = await engine.launch();
		log(`${name} ${browser.version()} (native bridge: ${transport})`);
		try {
			await checkRenderUi(name, browser, server, transport);
			await checkRenderHtml(name, browser, server, transport);
			await checkFailures(name, browser, server, transport);
			log(`${name}: PASS`);
		} catch (error) {
			failures += 1;
			console.error(`${name}: FAIL\n${error.stack ?? error}`);
		} finally {
			await browser.close();
		}
	}
} finally {
	await server.close();
}
log(`screenshots: ${outDir}`);
process.exit(failures === 0 ? 0 : 1);
