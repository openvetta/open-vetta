import { existsSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";

const electron = vi.hoisted(() => ({
	isPackaged: true,
	setDockIcon: vi.fn(),
	userDefaults: new Map<string, unknown>(),
	/** 每次通知发出时 Dock 插件能读到的图标。 */
	notified: [] as Array<{ event: string; icon: unknown }>,
}));
const catalog = vi.hoisted(() => ({ plugins: [] as Array<Record<string, unknown>> }));
const config = vi.hoisted(() => ({ current: {} as { appIconId?: string } }));

vi.mock("electron", () => ({
	app: {
		get isPackaged() {
			return electron.isPackaged;
		},
		dock: { setIcon: electron.setDockIcon },
	},
	BrowserWindow: { getAllWindows: () => [] },
	nativeImage: {
		createFromPath: (path: string) => fakeImage(path, path.includes("-mac") ? 1024 : 512),
		createEmpty: () => ({ isEmpty: () => true }),
		createFromBitmap: (_bitmap: Buffer, { width }: { width: number }) => fakeImage("composed", width),
	},
	systemPreferences: {
		setUserDefault: (key: string, _type: string, value: unknown) => electron.userDefaults.set(key, value),
		removeUserDefault: (key: string) => electron.userDefaults.delete(key),
		postNotification: (event: string) =>
			electron.notified.push({ event, icon: electron.userDefaults.get("DockTileIcon") }),
	},
}));
vi.mock("../plugins/plugin-catalog.js", () => ({
	listPlugins: () => catalog.plugins,
	onPluginsChanged: () => () => {},
}));
vi.mock("../logger.js", () => ({ getAppLogger: () => ({ warn: vi.fn() }) }));
vi.mock("../cache/application-cache-service.js", () => ({
	getApplicationCacheService: () => ({
		namespace: (name: string) => ({ path: (...parts: string[]) => join(cacheRoot, name, ...parts) }),
	}),
}));
vi.mock("../config/desktop-config-store.js", () => ({
	readConfigSync: () => config.current,
	updateDesktopConfig: async (update: (value: typeof config.current) => typeof config.current) => {
		config.current = update(config.current);
	},
}));

let cacheRoot = "";

/** 不透明的方图；内容不重要，只看尺寸是否对得上。 */
function fakeImage(path: string, size: number) {
	return {
		path,
		isEmpty: () => false,
		getSize: () => ({ width: size, height: size }),
		resize: ({ width }: { width: number }) => fakeImage(path, width),
		toBitmap: () => Buffer.alloc(size * size * 4, 0xff),
		toPNG: () => Buffer.from(`${path}:${size}`),
	};
}

const CHANGED = "com.vetta.desktop.DockTileIconChanged";

async function loadService(options: { platform?: NodeJS.Platform; isPackaged?: boolean; appIconId?: string } = {}) {
	electron.isPackaged = options.isPackaged ?? true;
	config.current = { appIconId: options.appIconId };
	vi.stubGlobal("process", {
		...process,
		cwd: () => "/repo",
		platform: options.platform ?? "darwin",
		resourcesPath: "/Resources",
	});
	vi.resetModules();
	return import("./app-icon-service.js");
}

beforeEach(() => {
	electron.userDefaults.clear();
	electron.notified.length = 0;
	electron.setDockIcon.mockClear();
	return () => vi.unstubAllGlobals();
});

describe("macOS 退出后的 Dock 图标", () => {
	it("选了自定义图标后，Dock 插件收到通知时能读到新图标", async () => {
		const service = await loadService();
		await service.setAppIconId("mini");
		expect(electron.notified).toEqual([{ event: CHANGED, icon: "mini" }]);
	});

	it("换回默认图标后清掉选择，Dock 恢复包内图标", async () => {
		const service = await loadService({ appIconId: "mini" });
		service.applyAppIcon();
		await service.setAppIconId("default");
		expect(electron.notified.at(-1)).toEqual({ event: CHANGED, icon: undefined });
	});

	it("升级前就选好图标的用户，启动一次即生效，不用重新选", async () => {
		const service = await loadService({ appIconId: "penguin" });
		service.applyAppIcon();
		expect(electron.notified).toEqual([{ event: CHANGED, icon: "penguin" }]);
	});

	it.each([
		{ platform: "darwin" as const, isPackaged: false },
		{ platform: "win32" as const, isPackaged: true },
	])("$platform（isPackaged=$isPackaged）不碰 macOS 用户默认值", async (options) => {
		const service = await loadService({ ...options, appIconId: "mini" });
		service.applyAppIcon();
		expect(electron.userDefaults.size).toBe(0);
		expect(electron.notified).toEqual([]);
	});
});

describe("插件随包的应用图标", () => {
	const ID = "winter-pack/frost";
	let root: string;
	const iconFile = () => electron.userDefaults.get("DockTileIconFile") as string | undefined;
	const plugin = (overrides: Record<string, unknown> = {}) => ({
		id: "winter-pack",
		enabled: true,
		version: "1.0.0",
		rootPath: root,
		appIcons: [{ id: "frost", label: "Frost", path: "frost.png" }],
		...overrides,
	});

	beforeEach(() => {
		root = mkdtempSync(join(tmpdir(), "vetta-app-icon-"));
		cacheRoot = join(root, "cache");
		writeFileSync(join(root, "frost.png"), "frost");
		catalog.plugins = [plugin()];
	});

	it("选中后 Dock 换上裁好的图，退出后 Dock 插件也能按路径找到它", async () => {
		const service = await loadService({ appIconId: "mini" });
		service.applyAppIcon();
		await service.setAppIconId(ID);

		expect(config.current.appIconId).toBe(ID);
		expect(existsSync(iconFile() ?? "")).toBe(true);
		expect(electron.setDockIcon.mock.lastCall?.[0]).toMatchObject({ path: iconFile() });
		expect(electron.userDefaults.has("DockTileIcon")).toBe(false);
	});

	it("重启后不等插件列表就能直接套用", async () => {
		await (await loadService()).setAppIconId(ID);
		const file = iconFile();
		catalog.plugins = [];
		electron.setDockIcon.mockClear();

		(await loadService({ appIconId: ID })).applyAppIcon();
		expect(electron.setDockIcon.mock.lastCall?.[0]).toMatchObject({ path: file });
	});

	it("停用插件后回到默认图标但记住选择，重新启用就恢复", async () => {
		const service = await loadService();
		await service.setAppIconId(ID);

		catalog.plugins = [plugin({ enabled: false })];
		expect(await service.refreshPluginAppIcon()).toBe(true);
		expect(electron.userDefaults.size).toBe(0);
		expect(service.getAppIconId()).toBe(ID);

		catalog.plugins = [plugin()];
		expect(await service.refreshPluginAppIcon()).toBe(true);
		expect(iconFile()).toBeTruthy();
	});

	it("插件没变就不重做图标，更新后才换新图；Windows 用的文件名不含路径分隔符", async () => {
		const service = await loadService({ platform: "win32" });
		await service.setAppIconId(ID);
		expect(service.getAppIconFileKey()).toMatch(/^winter-pack@frost@\d+$/);
		expect(await service.refreshPluginAppIcon()).toBe(false);

		catalog.plugins = [plugin({ version: "1.1.0" })];
		expect(await service.refreshPluginAppIcon()).toBe(true);
	});

	it.each(["../../etc/passwd", "winter-pack/../x", "a/b/c"])("拒绝会拼出其他路径的 id：%s", async (id) => {
		const service = await loadService({ appIconId: "mini" });
		expect(await service.setAppIconId(id)).toBe("default");
	});
});
