import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { VETTA_HOME_ENV } from "@vetta/action-rpc";
import AdmZip from "adm-zip";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

// 桌面配置（含语言偏好和工作区路径）走真实的 desktop-config-store，落在临时 VETTA_HOME 里；
// 只替换 Electron 这个进程外边界（原生文件对话框与 IPC）。
const state = vi.hoisted(() => ({
	handlers: new Map<string, (...args: unknown[]) => Promise<unknown>>(),
	openPaths: [] as string[],
	savePath: undefined as string | undefined,
	dialogTitles: [] as string[],
}));

vi.mock("electron", () => ({
	app: { getSystemLocale: () => "en-US", getLocale: () => "en-US" },
	ipcMain: {
		handle: (channel: string, handler: (...args: unknown[]) => Promise<unknown>) =>
			state.handlers.set(channel, handler),
		removeHandler: (channel: string) => state.handlers.delete(channel),
	},
	dialog: {
		showOpenDialog: async (options: { title: string }) => {
			state.dialogTitles.push(options.title);
			return { canceled: state.openPaths.length === 0, filePaths: state.openPaths };
		},
		showSaveDialog: async (options: { title: string }) => {
			state.dialogTitles.push(options.title);
			return { canceled: !state.savePath, filePath: state.savePath };
		},
	},
}));

const HAN = /[\u4e00-\u9fff]/;
const MANIFEST = "_vetta-export.json";

type Modules = {
	i18n: typeof import("../i18n/index.js");
	exporter: typeof import("./project-export.js");
	config: typeof import("../config/desktop-config-store.js");
};

const roots: string[] = [];
const previousHome = process.env[VETTA_HOME_ENV];

async function loadWithHome(language: "en" | "zh"): Promise<{ home: string; workspace: string; mods: Modules }> {
	const home = mkdtempSync(join(tmpdir(), "vetta-project-i18n-"));
	roots.push(home);
	const workspace = join(home, "workspace");
	mkdirSync(workspace, { recursive: true });
	writeFileSync(join(home, "desktop-config.json"), JSON.stringify({ language, workspacePath: workspace }), "utf8");
	process.env[VETTA_HOME_ENV] = home;
	vi.resetModules();
	state.handlers.clear();
	const mods: Modules = {
		i18n: await import("../i18n/index.js"),
		exporter: await import("./project-export.js"),
		config: await import("../config/desktop-config-store.js"),
	};
	mods.i18n.initAppLanguage();
	mods.exporter.registerProjectExportIpc();
	return { home, workspace, mods };
}

function manifest(overrides: Record<string, unknown> = {}): string {
	return JSON.stringify({
		format: "vetta-project-export",
		version: 1,
		type: "normal",
		name: "demo",
		originalPath: "/old/demo",
		rootDir: "demo",
		exportedAt: 1,
		...overrides,
	});
}

function writeZip(dir: string, name: string, entries: Record<string, string>): string {
	const zip = new AdmZip();
	for (const [entry, content] of Object.entries(entries)) zip.addFile(entry, Buffer.from(content, "utf8"));
	const path = join(dir, name);
	zip.writeZip(path);
	return path;
}

type Result = { error?: { code: string; message: string }; path?: string; name?: string } | null;

async function call(channel: string, ...args: unknown[]): Promise<Result> {
	const handler = state.handlers.get(channel);
	if (!handler) throw new Error(`no handler for ${channel}`);
	return (await handler({}, ...args)) as Result;
}

// 首次 import 要转译整个主进程模块图（本机约 3 秒，CI 更慢）。每个用例都要 resetModules 重新读取
// 随 VETTA_HOME 变化的配置路径，所以先在这里热身一次，让用例里的重新加载复用已转译的代码。
// project-export 在加载时就会初始化日志（logger.ts 在模块加载时算出日志目录，并迁移旧日志、安排清理），
// 因此热身之前必须先把 VETTA_HOME 指到临时目录，否则这些副作用会落在用户真实的应用目录里。
beforeAll(async () => {
	const warmupHome = mkdtempSync(join(tmpdir(), "vetta-project-i18n-warmup-"));
	roots.push(warmupHome);
	process.env[VETTA_HOME_ENV] = warmupHome;
	await import("../i18n/index.js");
	await import("./project-export.js");
	await import("../config/desktop-config-store.js");
}, 60_000);

beforeEach(() => {
	state.openPaths = [];
	state.savePath = undefined;
	state.dialogTitles = [];
});

afterAll(() => {
	if (previousHome === undefined) delete process.env[VETTA_HOME_ENV];
	else process.env[VETTA_HOME_ENV] = previousHome;
	for (const root of roots) rmSync(root, { recursive: true, force: true });
});

describe("project export and import errors follow the app language", () => {
	async function importMessage(zipPath: string): Promise<string> {
		state.openPaths = [zipPath];
		return (await call((await import("./project-export.js")).PROJECT_EXPORT_CHANNELS.IMPORT))?.error?.message ?? "";
	}

	it("reports an unusable zip, a missing manifest and a wrong format in English", async () => {
		const { home } = await loadWithHome("en");
		const notAZip = join(home, "not-a-zip.zip");
		writeFileSync(notAZip, "plain text");
		const noManifest = writeZip(home, "no-manifest.zip", { "demo/readme.txt": "hi" });
		const wrongFormat = writeZip(home, "wrong-format.zip", { [MANIFEST]: manifest({ format: "other" }) });

		const messages = [
			await importMessage(notAZip),
			await importMessage(noManifest),
			await importMessage(wrongFormat),
		];

		expect(messages).toEqual(Array(3).fill("This project is not supported"));
	});

	it("reports an unsupported export version, project type and incomplete manifest in English", async () => {
		const { home } = await loadWithHome("en");

		expect(await importMessage(writeZip(home, "v.zip", { [MANIFEST]: manifest({ version: 99 }) }))).toBe(
			"Unsupported export version: 99",
		);
		expect(await importMessage(writeZip(home, "t.zip", { [MANIFEST]: manifest({ type: "flowing" }) }))).toBe(
			"Unsupported project type: flowing",
		);
		expect(await importMessage(writeZip(home, "n.zip", { [MANIFEST]: manifest({ name: "" }) }))).toBe(
			"This project is not supported",
		);
		expect(await importMessage(writeZip(home, "r.zip", { [MANIFEST]: manifest({ rootDir: "" }) }))).toBe(
			"This project is not supported",
		);
	});

	it("imports a valid project into the workspace, which proves the config the other cases rely on is real", async () => {
		const { home, workspace } = await loadWithHome("en");
		const zip = writeZip(home, "ok.zip", { [MANIFEST]: manifest(), "demo/readme.txt": "hi" });
		state.openPaths = [zip];

		const result = await call((await import("./project-export.js")).PROJECT_EXPORT_CHANNELS.IMPORT);

		expect(result).toMatchObject({ name: "demo", path: join(workspace, "demo") });
		expect(existsSync(join(workspace, "demo", "readme.txt"))).toBe(true);
		expect(result?.error).toBeUndefined();
	});

	// 一个真实的解压失败：压缩包里的 `docs` 是目录条目，紧接着又有一个名为 `docs` 的文件条目，
	// 解压到磁盘时先建出目录，再对同一路径写文件就会抛 EISDIR。这发生在解压的 try 块内，会被包成「解压失败」。
	// adm-zip 读取时已把含 `..` 的条目名规范化，「非法路径条目」那一支是纵深防御，
	// 用真实压缩包无法触达，所以这里不为它造 mock。
	it("reports a failed extraction in English and rolls the project back", async () => {
		const { home, workspace } = await loadWithHome("en");
		const zip = new AdmZip();
		zip.addFile(MANIFEST, Buffer.from(manifest()));
		zip.addFile("demo/docs/", Buffer.alloc(0));
		zip.addFile("demo/docs", Buffer.from("now a file"));
		const zipPath = join(home, "clash.zip");
		zip.writeZip(zipPath);

		const message = await importMessage(zipPath);

		expect(message).toMatch(/^Extraction failed: .+/);
		expect(HAN.test(message)).toBe(false);
		expect(existsSync(join(workspace, "demo"))).toBe(false);
	});

	it("localizes export errors and both dialog titles", async () => {
		const { home } = await loadWithHome("en");
		const channels = (await import("./project-export.js")).PROJECT_EXPORT_CHANNELS;

		expect((await call(channels.EXPORT, ""))?.error?.message).toBe("The project path is not valid");

		const flowing = join(home, "flowing");
		mkdirSync(join(flowing, ".vetta"), { recursive: true });
		writeFileSync(join(flowing, ".vetta", "meta.json"), JSON.stringify({ type: "flowing" }));
		expect((await call(channels.EXPORT, flowing))?.error?.message).toBe(
			"Only regular projects and batch projects can be exported",
		);

		const normal = join(home, "normal");
		mkdirSync(normal, { recursive: true });
		await call(channels.EXPORT, normal);
		await call(channels.IMPORT);
		expect(state.dialogTitles).toEqual(["Export project", "Import project"]);
	});

	it("follows the language saved in the config, and keeps the Chinese text in Chinese", async () => {
		const { home } = await loadWithHome("zh");
		const channels = (await import("./project-export.js")).PROJECT_EXPORT_CHANNELS;

		expect(await importMessage(writeZip(home, "zh-v.zip", { [MANIFEST]: manifest({ version: 99 }) }))).toBe(
			"不支持的导出版本：99",
		);
		state.dialogTitles = [];
		await call(channels.IMPORT);
		expect(state.dialogTitles).toEqual(["导入项目"]);
	});
});
