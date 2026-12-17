import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { VETTA_HOME_ENV } from "@vetta/action-rpc";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

// 语言偏好走真实的桌面配置（临时 VETTA_HOME），文案走真实的 mainT；
// 只替换 Electron 这个进程外边界，记录原生对话框收到的参数。
const electron = vi.hoisted(() => ({
	handlers: new Map<string, (...args: unknown[]) => unknown>(),
	openOptions: [] as unknown[],
	saveOptions: [] as unknown[],
}));

vi.mock("electron", () => ({
	app: { getSystemLocale: () => "en-US", getLocale: () => "en-US" },
	ipcMain: {
		handle: (channel: string, handler: (...args: unknown[]) => unknown) => electron.handlers.set(channel, handler),
		removeHandler: (channel: string) => electron.handlers.delete(channel),
	},
	dialog: {
		showOpenDialog: async (options: unknown) => {
			electron.openOptions.push(options);
			return { canceled: true, filePaths: [] };
		},
		showSaveDialog: async (options: unknown) => {
			electron.saveOptions.push(options);
			return { canceled: true, filePath: undefined };
		},
	},
}));

const HAN = /[\u4e00-\u9fff]/;
const roots: string[] = [];
const previousHome = process.env[VETTA_HOME_ENV];

async function register(language: "en" | "zh") {
	const home = mkdtempSync(join(tmpdir(), "vetta-dialog-i18n-"));
	roots.push(home);
	writeFileSync(join(home, "desktop-config.json"), JSON.stringify({ language }), "utf8");
	process.env[VETTA_HOME_ENV] = home;
	vi.resetModules();
	electron.handlers.clear();
	electron.openOptions.length = 0;
	electron.saveOptions.length = 0;
	const { initAppLanguage } = await import("../i18n/index.js");
	initAppLanguage();
	const { registerDialogIpc } = await import("./dialog.js");
	registerDialogIpc();
	return {
		openFileContents: (options: unknown) => electron.handlers.get("vetta:dialog:open-file-contents")?.({}, options),
		saveHtml: () => electron.handlers.get("vetta:dialog:save-html")?.({}, "chat.html", "<p>x</p>"),
	};
}

// logger.ts 在加载时就确定日志目录，所以热身之前必须先把 VETTA_HOME 指到临时目录；
// 首次 import 还要转译整个对话框模块图，放在 beforeAll 里不占用例自己的超时。
beforeAll(async () => {
	const warmupHome = mkdtempSync(join(tmpdir(), "vetta-dialog-i18n-warmup-"));
	roots.push(warmupHome);
	process.env[VETTA_HOME_ENV] = warmupHome;
	await import("../i18n/index.js");
	await import("./dialog.js");
}, 60_000);

afterAll(() => {
	if (previousHome === undefined) delete process.env[VETTA_HOME_ENV];
	else process.env[VETTA_HOME_ENV] = previousHome;
	for (const root of roots) rmSync(root, { recursive: true, force: true });
});

describe("native dialog titles follow the app language", () => {
	it("titles the open-file-contents picker in English when the caller gives no title", async () => {
		const dialogs = await register("en");

		await dialogs.openFileContents({});
		await dialogs.openFileContents({ title: "   " });

		expect(electron.openOptions).toEqual([
			{ properties: ["openFile"], title: "Select File" },
			{ properties: ["openFile"], title: "Select File" },
		]);
	});

	it("keeps a title provided by the caller", async () => {
		const dialogs = await register("en");

		await dialogs.openFileContents({ title: "Import Backup" });

		expect(electron.openOptions).toEqual([{ properties: ["openFile"], title: "Import Backup" }]);
	});

	it("titles the HTML export save dialog in English", async () => {
		const dialogs = await register("en");

		await dialogs.saveHtml();

		expect(electron.saveOptions).toEqual([
			{
				title: "Export Conversation as HTML",
				defaultPath: "chat.html",
				filters: [{ name: "HTML", extensions: ["html"] }],
			},
		]);
		expect(JSON.stringify(electron.saveOptions)).not.toMatch(HAN);
	});

	it("keeps the Chinese titles when the app language is Chinese", async () => {
		const dialogs = await register("zh");

		await dialogs.openFileContents({});
		await dialogs.saveHtml();

		expect(electron.openOptions).toEqual([{ properties: ["openFile"], title: "选择文件" }]);
		expect(electron.saveOptions).toEqual([
			{
				title: "导出会话 HTML",
				defaultPath: "chat.html",
				filters: [{ name: "HTML", extensions: ["html"] }],
			},
		]);
	});
});
