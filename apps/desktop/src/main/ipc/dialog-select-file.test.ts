import { join } from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
	handlers: new Map<string, (...args: unknown[]) => unknown>(),
	removeHandler: vi.fn(),
	showOpenDialog: vi.fn(),
}));

vi.mock("electron", () => ({
	ipcMain: {
		handle: (channel: string, handler: (...args: unknown[]) => unknown) => mocks.handlers.set(channel, handler),
		removeHandler: (channel: string) => {
			mocks.handlers.delete(channel);
			mocks.removeHandler(channel);
		},
	},
	dialog: { showOpenDialog: mocks.showOpenDialog },
}));
vi.mock("node:os", async () => {
	const actual = await vi.importActual<typeof import("node:os")>("node:os");
	return { ...actual, homedir: () => "/home/me" };
});
vi.mock("../i18n/index.js", () => ({ mainT: (key: string) => key }));
vi.mock("../logger.js", () => ({ getAppLogger: () => ({ info: vi.fn(), warn: vi.fn(), error: vi.fn() }) }));
vi.mock("../image-cache/image-cache-service.js", () => ({
	persistImageCache: vi.fn(),
	persistImageFileCache: vi.fn(),
	persistPastedText: vi.fn(),
}));
vi.mock("../image-cache/attachment-staging.js", () => ({ stageLocalAttachments: vi.fn() }));
vi.mock("./fs.js", () => ({ allowProjectRoot: vi.fn(), assertPathReadableForPreview: vi.fn() }));

const { registerDialogIpc } = await import("./dialog");

describe("dialog select-file IPC", () => {
	beforeEach(() => {
		mocks.handlers.clear();
		mocks.removeHandler.mockClear();
		mocks.showOpenDialog.mockReset();
	});

	it("返回用户选中的单个路径，取消时返回 null", async () => {
		registerDialogIpc();
		const handler = mocks.handlers.get("vetta:dialog:select-file");
		expect(handler).toBeDefined();

		const seen: unknown[] = [];
		mocks.showOpenDialog.mockImplementationOnce(async (options: unknown) => {
			seen.push(options);
			return { canceled: false, filePaths: ["/home/me/.ssh/id_ed25519"] };
		});
		await expect(handler?.({}, { title: "Choose Private Key" })).resolves.toBe("/home/me/.ssh/id_ed25519");

		mocks.showOpenDialog.mockImplementationOnce(async (options: unknown) => {
			seen.push(options);
			return { canceled: true, filePaths: [] };
		});
		await expect(handler?.({}, {})).resolves.toBeNull();

		expect(seen).toEqual([
			{ properties: ["openFile"], title: "Choose Private Key" },
			{ properties: ["openFile"], title: "dialog.selectFile" },
		]);
	});

	it("展开默认路径中的家目录写法，并清理非法过滤器", async () => {
		registerDialogIpc();
		const handler = mocks.handlers.get("vetta:dialog:select-file");
		let seen: unknown;
		mocks.showOpenDialog.mockImplementationOnce(async (options: unknown) => {
			seen = options;
			return { canceled: false, filePaths: ["/home/me/.ssh/id_rsa"] };
		});

		await handler?.(
			{},
			{
				title: "   ",
				defaultPath: "~/.ssh/id_ed25519",
				filters: [
					{ name: "Private Key Files", extensions: ["pem", "key", 42, ""] },
					{ name: "Empty", extensions: [] },
					{ name: 7, extensions: ["pem"] },
					"not-a-filter",
				],
			},
		);

		// 主进程按当前平台拼接家目录：Windows 上会得到 `\\home\\me\\...`，断言必须跟着平台走。
		expect(seen).toEqual({
			properties: ["openFile"],
			title: "dialog.selectFile",
			defaultPath: join("/home/me", ".ssh/id_ed25519"),
			filters: [{ name: "Private Key Files", extensions: ["pem", "key"] }],
		});
	});

	it("teardown 移除 select-file 通道", () => {
		const teardown = registerDialogIpc();
		expect(mocks.handlers.has("vetta:dialog:select-file")).toBe(true);
		teardown();
		expect(mocks.handlers.has("vetta:dialog:select-file")).toBe(false);
	});
});
