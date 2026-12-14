import { beforeEach, describe, expect, it, vi } from "vitest";

const electron = vi.hoisted(() => ({
	isPackaged: true,
	setDockIcon: vi.fn(),
	userDefaults: new Map<string, unknown>(),
	/** 每次通知发出时 Dock 插件能读到的图标。 */
	notified: [] as Array<{ event: string; icon: unknown }>,
}));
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
		createFromPath: (path: string) => ({ path, isEmpty: () => false }),
		createEmpty: () => ({ isEmpty: () => true }),
	},
	systemPreferences: {
		setUserDefault: (key: string, _type: string, value: unknown) => electron.userDefaults.set(key, value),
		removeUserDefault: (key: string) => electron.userDefaults.delete(key),
		postNotification: (event: string) =>
			electron.notified.push({ event, icon: electron.userDefaults.get("DockTileIcon") }),
	},
}));
vi.mock("../config/desktop-config-store.js", () => ({
	readConfigSync: () => config.current,
	updateDesktopConfig: async (update: (value: typeof config.current) => typeof config.current) => {
		config.current = update(config.current);
	},
}));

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
