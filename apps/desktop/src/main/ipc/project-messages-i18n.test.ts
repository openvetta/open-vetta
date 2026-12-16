import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import AdmZip from "adm-zip";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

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
vi.mock("../config/desktop-config-store.js", () => ({ readConfigSync: () => ({ language: "en" }) }));
vi.mock("../logger.js", () => ({ getAppLogger: () => ({ info: vi.fn(), warn: vi.fn(), error: vi.fn() }) }));
vi.mock("./fs.js", () => ({
	allowProjectRoot: vi.fn(),
	readDesktopConfig: async () => ({ workspacePath: "", projects: [] }),
	updateDesktopConfig: vi.fn(),
}));

import { applyLanguagePreference, initAppLanguage } from "../i18n/index.js";
import { PROJECT_EXPORT_CHANNELS, registerProjectExportIpc } from "./project-export.js";

const HAN = /[\u4e00-\u9fff]/;
const MANIFEST = "_vetta-export.json";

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

async function call(
	channel: string,
	...args: unknown[]
): Promise<{ error?: { code: string; message: string } } | null> {
	const handler = state.handlers.get(channel);
	if (!handler) throw new Error(`no handler for ${channel}`);
	return (await handler({}, ...args)) as { error?: { code: string; message: string } } | null;
}

describe("project export and import errors follow the app language", () => {
	let dir: string;
	let dispose: () => void;

	beforeAll(() => {
		dir = mkdtempSync(join(tmpdir(), "vetta-project-i18n-"));
		dispose = registerProjectExportIpc();
	});

	afterAll(() => {
		dispose();
		rmSync(dir, { recursive: true, force: true });
	});

	beforeEach(() => {
		state.openPaths = [];
		state.savePath = undefined;
		state.dialogTitles = [];
		initAppLanguage();
		applyLanguagePreference("en");
	});

	async function importError(zipPath: string): Promise<string> {
		state.openPaths = [zipPath];
		const result = await call(PROJECT_EXPORT_CHANNELS.IMPORT);
		return result?.error?.message ?? "";
	}

	it("reports an unusable zip, a missing manifest and a wrong format in English", async () => {
		const notAZip = join(dir, "not-a-zip.zip");
		writeFileSync(notAZip, "plain text");
		const noManifest = writeZip(dir, "no-manifest.zip", { "demo/readme.txt": "hi" });
		const wrongFormat = writeZip(dir, "wrong-format.zip", { [MANIFEST]: manifest({ format: "other" }) });

		const messages = [await importError(notAZip), await importError(noManifest), await importError(wrongFormat)];

		expect(messages).toEqual(Array(3).fill("This project is not supported"));
	});

	it("reports an unsupported export version and project type in English", async () => {
		const newer = writeZip(dir, "newer.zip", { [MANIFEST]: manifest({ version: 99 }) });
		const odd = writeZip(dir, "odd.zip", { [MANIFEST]: manifest({ type: "flowing" }) });

		expect(await importError(newer)).toBe("Unsupported export version: 99");
		expect(await importError(odd)).toBe("Unsupported project type: flowing");
	});

	it("reports an incomplete manifest in English", async () => {
		const noName = writeZip(dir, "no-name.zip", { [MANIFEST]: manifest({ name: "" }) });
		const noRoot = writeZip(dir, "no-root.zip", { [MANIFEST]: manifest({ rootDir: "" }) });

		expect(await importError(noName)).toBe("This project is not supported");
		expect(await importError(noRoot)).toBe("This project is not supported");
	});

	it("localizes export errors and both dialog titles", async () => {
		expect((await call(PROJECT_EXPORT_CHANNELS.EXPORT, ""))?.error?.message).toBe("The project path is not valid");

		const flowing = join(dir, "flowing");
		mkdirSync(join(flowing, ".vetta"), { recursive: true });
		writeFileSync(join(flowing, ".vetta", "meta.json"), JSON.stringify({ type: "flowing" }));
		expect((await call(PROJECT_EXPORT_CHANNELS.EXPORT, flowing))?.error?.message).toBe(
			"Only regular projects and batch projects can be exported",
		);

		const normal = join(dir, "normal");
		mkdirSync(normal, { recursive: true });
		await call(PROJECT_EXPORT_CHANNELS.EXPORT, normal);
		await call(PROJECT_EXPORT_CHANNELS.IMPORT);
		expect(state.dialogTitles).toEqual(["Export project", "Import project"]);
	});

	it("never leaks Chinese into the English messages", async () => {
		const zips = [
			writeZip(dir, "a.zip", { "x.txt": "x" }),
			writeZip(dir, "b.zip", { [MANIFEST]: manifest({ version: 99 }) }),
			writeZip(dir, "c.zip", { [MANIFEST]: manifest({ type: "flowing" }) }),
		];
		const messages = [await importError(zips[0]), await importError(zips[1]), await importError(zips[2])];

		expect(messages.filter((message) => HAN.test(message))).toEqual([]);
	});

	it("keeps the Chinese text when the language is Chinese", async () => {
		applyLanguagePreference("zh");
		const noManifest = writeZip(dir, "zh-no-manifest.zip", { "demo/readme.txt": "hi" });
		const newer = writeZip(dir, "zh-newer.zip", { [MANIFEST]: manifest({ version: 99 }) });

		expect(await importError(noManifest)).toBe("不支持的项目");
		expect(await importError(newer)).toBe("不支持的导出版本：99");
		state.dialogTitles = [];
		state.openPaths = [];
		await call(PROJECT_EXPORT_CHANNELS.IMPORT);
		expect(state.dialogTitles).toEqual(["导入项目"]);
	});
});
