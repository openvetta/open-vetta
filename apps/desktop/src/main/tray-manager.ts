import { execFile } from "node:child_process";
import { app, Menu, nativeImage, nativeTheme, Tray } from "electron";
import { mainT } from "./i18n/index.js";
import { getAppLogger } from "./logger.js";
import { getMainWindow, iconPath, showMainWindow, trayIconPaths } from "./window-manager.js";

const log = getAppLogger("tray");

const isWindows = process.platform === "win32";
const isMac = process.platform === "darwin";

let tray: Tray | null = null;
let hideToTrayOnClose = true;

export function getHideToTrayOnClose(): boolean {
	return hideToTrayOnClose;
}

export function setHideToTrayOnClose(value: boolean): void {
	hideToTrayOnClose = value;
	rebuildTrayContextMenu();
}

export function getTray(): Tray | null {
	return tray;
}

function buildTrayMenu(): Electron.Menu {
	const mainWindow = getMainWindow();
	const isVisible = mainWindow?.isVisible() ?? false;
	const toggleItem = {
		label: isVisible ? mainT("tray.hideWindow") : mainT("tray.showWindow"),
		click: () => {
			const win = getMainWindow();
			if (!win) return;
			if (win.isVisible()) {
				win.hide();
			} else {
				showMainWindow();
			}
			rebuildTrayContextMenu();
		},
	};

	// Mac 不接入 hide-to-tray 分支（close 走 Electron 默认隐藏窗口、应用留 Dock），
	// 菜单只保留显示/隐藏 + 退出，避免暴露在 Mac 上无效的切换项。
	if (isMac) {
		return Menu.buildFromTemplate([
			toggleItem,
			{ type: "separator" },
			{
				label: mainT("tray.quitVetta"),
				click: () => {
					(app as typeof app & { isQuitting?: boolean }).isQuitting = true;
					if (tray) {
						tray.destroy();
						tray = null;
					}
					app.quit();
				},
			},
		]);
	}

	return Menu.buildFromTemplate([
		toggleItem,
		{
			label: hideToTrayOnClose ? mainT("tray.quit") : mainT("tray.hideToTray"),
			click: () => {
				(app as typeof app & { isQuitting?: boolean }).isQuitting = true;
				if (tray) {
					tray.destroy();
					tray = null;
				}
				app.quit();
			},
		},
	]);
}

// Windows 托盘图标要与任务栏明暗相反：深色任务栏配白色字形。
// 任务栏颜色跟随「系统模式」(SystemUsesLightTheme)，它可以和「应用模式」不同，所以不能
// 只看 nativeTheme.shouldUseDarkColors；个性化里的强调色 / 透明任务栏还会在应用主题不变
// 的情况下改掉任务栏底色，所以 nativeTheme 的 updated 事件也不够，必须另起一个轮询。
let winTaskbarIsDark = true; // Windows 11 默认深色任务栏

/**
 * 任务栏颜色的轮询间隔。
 *
 * 注册表没有变更通知能覆盖「个性化 → 颜色」的即时生效，而托盘图标错色只是观感问题：
 * 1.5 秒一次 `reg query` 足够及时，代价也可以忽略（只在 Windows 上跑，且进程常驻）。
 */
const WIN_TASKBAR_POLL_MS = 1500;

function readWinTaskbarIsDark(): Promise<boolean> {
	return new Promise((resolve) => {
		execFile(
			"reg",
			[
				"query",
				"HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Themes\\Personalize",
				"/v",
				"SystemUsesLightTheme",
			],
			{ windowsHide: true },
			(err, stdout) => {
				if (err) return resolve(nativeTheme.shouldUseDarkColors); // 读不到就退回应用主题
				const m = stdout.match(/SystemUsesLightTheme\s+REG_DWORD\s+0x([0-9a-f]+)/i);
				resolve(m ? Number.parseInt(m[1], 16) === 0 : nativeTheme.shouldUseDarkColors);
			},
		);
	});
}

// 不要 resize：会丢掉 @2x、.ico 多尺寸和模板标记，图标重新变糊。
function loadTrayIcon(): Electron.NativeImage {
	if (isMac) {
		const image = nativeImage.createFromPath(trayIconPaths.macTemplate);
		if (!image.isEmpty()) image.setTemplateImage(true);
		return image;
	}
	if (isWindows) {
		return nativeImage.createFromPath(
			winTaskbarIsDark ? trayIconPaths.winDarkTaskbar : trayIconPaths.winLightTaskbar,
		);
	}
	const icon = nativeImage.createFromPath(iconPath[process.platform]);
	return icon.isEmpty() ? icon : icon.resize({ width: 22, height: 22 });
}

async function refreshWinTrayIcon(): Promise<void> {
	if (!isWindows || !tray) return;
	const next = await readWinTaskbarIsDark();
	if (next === winTaskbarIsDark || !tray) return;
	winTaskbarIsDark = next;
	const image = loadTrayIcon();
	if (!image.isEmpty()) tray.setImage(image);
}

let winTaskbarWatchStarted = false;

/**
 * 持续跟住任务栏明暗。
 *
 * 只挂 `nativeTheme.updated` 不够：那是应用主题的变化，而任务栏颜色由「系统模式」和
 * 个性化里的强调色决定，后者变化时应用主题可以一动不动。轮询是这里唯一可靠的办法——
 * 注册表没有能覆盖这条路径的变更通知。
 */
function watchWinTaskbarTheme(): void {
	if (winTaskbarWatchStarted) return;
	winTaskbarWatchStarted = true;
	void refreshWinTrayIcon(); // 首次读取真实任务栏颜色
	const timer = setInterval(() => void refreshWinTrayIcon(), WIN_TASKBAR_POLL_MS);
	timer.unref?.();
	// 应用主题切换时立刻刷一次，不必等下一轮轮询。
	nativeTheme.on("updated", () => void refreshWinTrayIcon());
}

export function createTray(): void {
	if (tray) return;

	const trayIcon = loadTrayIcon();
	log.debug(`Icon loaded: platform=${process.platform}, isEmpty=${trayIcon.isEmpty()}`);
	if (trayIcon.isEmpty()) {
		log.warn("Icon not found, skipping tray creation");
		return;
	}

	tray = new Tray(trayIcon);
	log.info("Created successfully");
	// 托盘提示就是产品名，不进 i18n：它在所有语言下都写「Vetta」。
	tray.setToolTip("Vetta");
	tray.setContextMenu(buildTrayMenu());

	if (isWindows) watchWinTaskbarTheme();

	// Mac 状态栏惯例：左/右键都由 setContextMenu 默认弹菜单，不另绑 click。
	// Win/Linux：左键切换主窗口显隐，右键走上下文菜单。
	if (!isMac) {
		tray.on("click", () => {
			const win = getMainWindow();
			if (!win) return;
			if (win.isVisible()) {
				win.hide();
			} else {
				showMainWindow();
			}
			rebuildTrayContextMenu();
		});
	}
}

export function rebuildTrayContextMenu(): void {
	if (!tray) return;
	tray.setContextMenu(buildTrayMenu());
}
