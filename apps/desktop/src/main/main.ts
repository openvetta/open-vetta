import { mkdir, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { app, BrowserWindow, dialog, ipcMain, nativeTheme, powerMonitor, protocol, session, shell } from "electron";
import { APP_RUNTIME_NAME } from "../shared/app-identity.js";
import { PLUGIN_PACKAGE_OPEN_EVENT } from "../shared/plugin-ipc.js";
import { configureRendererCdp } from "./app-debug/ui/renderer-cdp.js";
import { registerAppLifecycleIpc } from "./app-lifecycle.js";
import { getAppVersion } from "./app-version.js";
import { detectCliMode } from "./cli/detect-cli-mode.js";
import { startLocalCrashReporter } from "./crash-dumps.js";
import {
	getDiagnosticsLogPath,
	installChromiumFetchForMain,
	installMainDiagnostics,
	registerLocalNetworkAccess,
} from "./diagnostics.js";
import { revealItemInFolder } from "./filesystem/reveal-item.js";
import { fixPathAsync } from "./fix-path.js";
import { initAppLanguage } from "./i18n/index.js";
import type { IpcTeardown } from "./ipc/index.js";
import type { DesktopLocalRpcServerHandle } from "./local-rpc/server.js";
import { getAppLogger } from "./logger.js";
import { openExternalUrl } from "./open-external.js";
import { pluginPackageOpenQueue } from "./plugins/plugin-package-open-queue.js";
import {
	APP_ASSET_PROTOCOL_PRIVILEGE,
	FILE_PROTOCOL_PRIVILEGE,
	MEDIA_PROTOCOL_PRIVILEGE,
	PLUGIN_PROTOCOL_PRIVILEGES,
	THEME_PROTOCOL_PRIVILEGE,
} from "./protocol-privileges.js";
import { executeBeforeQuit, setQuitCleanup } from "./quit-cleanup.js";
import { configureRemoteVideoEncoding } from "./remote-control/remote-video-encoding.js";
import {
	createTray,
	getHideToTrayOnClose,
	getTray,
	rebuildTrayContextMenu,
	setHideToTrayOnClose,
} from "./tray-manager.js";
import { consumePendingUpdateRelaunch } from "./update-relaunch-marker.js";
import { getVettaHomePath, VETTA_HOME_ENV } from "./vetta-home.js";
import {
	createWindow,
	getMainWindow,
	loadMainWindow,
	markMainWindowBootPainted,
	markMainWindowRendererReady,
	revealMainWindow,
	setMainWindow,
	setRendererSuspendedListener,
	setRendererSuspensionBlocked,
	setRendererSuspensionBlocker,
	showMainWindow,
	wakeSuspendedMainWindowRenderer,
} from "./window-manager.js";
import { initWindowsTaskbarIdentity } from "./windows-taskbar-identity.js";

configureRemoteVideoEncoding(app.commandLine, process.platform, process.versions.chrome ?? "");

// 启动早期异步修复 GUI 进程的 PATH(补回 homebrew 等登录 shell 路径),不阻塞
// app.whenReady() 和首屏窗口创建。详见 fix-path.ts。
void fixPathAsync();

const PROTOCOL = "vetta";
// registerSchemesAsPrivileged 整个进程只能调用一次且须在 ready 前：
// 所有自定义 scheme（插件、主题、应用资源、媒体流）的特权声明在此合并注册。
protocol.registerSchemesAsPrivileged([
	...PLUGIN_PROTOCOL_PRIVILEGES,
	THEME_PROTOCOL_PRIVILEGE,
	MEDIA_PROTOCOL_PRIVILEGE,
	FILE_PROTOCOL_PRIVILEGE,
	APP_ASSET_PROTOCOL_PRIVILEGE,
]);
const isMac = process.platform === "darwin";
const appRoot = app.isPackaged ? app.getAppPath() : process.cwd();
const devMainEntryPath = join(appRoot, "dist/main/index.js");
const packagedCliBinaryName = process.platform === "win32" ? "vetta.exe" : "vetta";
const packagedCliPlatformTag = `${process.platform}-${process.arch}`;
const packagedCliAppPath = join(process.resourcesPath, "cli-app", "bin", packagedCliPlatformTag, packagedCliBinaryName);
// 仅扫描 argv 判断是否 one-shot CLI / agent-rpc，不提前加载各 CLI 实现模块；
// 具体的 parse/run 在 app.whenReady 对应分支里按需动态导入。
const cliMode = detectCliMode(process.argv);
const isCliMode = cliMode !== null;

// 给 V8 老生代一个明确上限：超过会抛 `RangeError: Invalid string length` /
// JS heap out of memory，能被 uncaughtException 接到并落盘栈；否则任 RSS 自然
// 膨胀，最终被 Linux OOM Killer SIGKILL，进程静默消失、连一行日志都来不及写。
// 4096MB 是当前桌面端图片/PDF/批量任务工作集的经验上限，未来如果常驻数据更大
// 再上调；CLI 模式跑短任务，沿用默认值即可。
if (!isCliMode) {
	app.commandLine.appendSwitch("js-flags", "--max-old-space-size=4096");
	if (isMac) {
		// Electron 37 (Chromium 138) 在 macOS 上默认启用 SkiaGraphite，在毛玻璃窗口 +
		// 全屏 backdrop-filter 浮层（SplashPanel）上会触发严重 GPU 合成卡顿；回退到 Ganesh Metal。
		const disabled = app.commandLine
			.getSwitchValue("disable-features")
			.split(",")
			.map((value) => value.trim())
			.filter(Boolean);
		if (!disabled.some((value) => value.split(/[<:]/)[0] === "SkiaGraphite")) {
			app.commandLine.appendSwitch("disable-features", [...disabled, "SkiaGraphite"].join(","));
		}
	}
	// 尽早启动，覆盖 ready 之前就可能发生的原生崩溃（例如拉起 GPU / 渲染进程时 Chromium 自己 CHECK 失败）。
	startLocalCrashReporter();
}

// agent-rpc mode talks to its parent over stdout via the coding-agent
// RPC protocol (NDJSON). Two console-related hazards we have to defuse:
//
//   1) installMainDiagnostics() monkey-patches console.log into a file
//      logger. coding-agent's RPC output goes through `console.log` so
//      the patch would swallow every response and the sidecar hangs on
//      handshake. Skip it.
//   2) Other main-process modules (installChromiumFetchForMain,
//      registerLocalNetworkAccess, sandbox probes…) call `console.log`
//      for status. With (1) skipped, those land on raw stdout and
//      interleave with RPC NDJSON, corrupting the protocol. Redirect
//      every console method to stderr in agent-rpc mode so the only
//      thing on stdout is coding-agent's own JSON.
if (cliMode === "agent-rpc") {
	const writeStderr = (level: string, args: unknown[]) => {
		const line = args.map((a) => (typeof a === "string" ? a : JSON.stringify(a, null, 0))).join(" ");
		process.stderr.write(`[${level}] ${line}\n`);
	};
	console.log = (...args: unknown[]) => writeStderr("log", args);
	console.info = (...args: unknown[]) => writeStderr("info", args);
	console.warn = (...args: unknown[]) => writeStderr("warn", args);
	console.error = (...args: unknown[]) => writeStderr("error", args);
	console.debug = (...args: unknown[]) => writeStderr("debug", args);
	// Quietly swallow stdin errors so a parent-side EPIPE / ECONNRESET
	// doesn't surface as a Node unhandledException before readline has
	// a chance to attach its own listeners. Deliberately do NOT call
	// resume() here — that would drain bytes the downstream readline
	// expects to read as the handshake line.
	if (process.stdin) {
		process.stdin.on("error", () => {});
	}
} else {
	installMainDiagnostics();
}
const mainLog = getAppLogger("main");
/** 项目自建的 Cloudflare 中继；用户可在配置里改成自己的部署。换托管时改这个域名的指向，不改地址。 */
const DEFAULT_REMOTE_RELAY_BASE_URL = "wss://relay.openvetta.com";
/** 以前的默认中继：之前配对的手机还记着它，电脑在那里也等着，直到告诉过手机新地址。 */
const LEGACY_REMOTE_RELAY_BASE_URLS = ["wss://relay.flowerwine.dpdns.org"];
const rendererCdp = configureRendererCdp({
	isCliMode,
	isPackaged: app.isPackaged,
	devServerUrl: process.env.VETTA_DESKTOP_DEV_URL,
	portValue: process.env.VETTA_DEBUG_CDP_PORT,
});
process.env[VETTA_HOME_ENV] = getVettaHomePath();

if (isCliMode) {
	const cliUserDataDir =
		cliMode === "ocr"
			? "vetta-ocr-cli"
			: cliMode === "pdf"
				? "vetta-pdf-cli"
				: cliMode === "action"
					? `vetta-action-cli-${process.pid}`
					: cliMode === "help"
						? `vetta-help-cli-${process.pid}`
						: `vetta-agent-rpc-${process.pid}`;
	app.setPath("userData", join(tmpdir(), cliUserDataDir));
	app.commandLine.appendSwitch("disable-gpu");
	app.commandLine.appendSwitch("disable-gpu-shader-disk-cache");
	app.commandLine.appendSwitch("disk-cache-size", "0");
	// Linux: the CLI/agent-rpc child is a headless Electron spawned from
	// within the parent Electron (im-gateway → coding-agent-spec bin =
	// process.execPath + --agent-rpc). Chromium's setuid/namespace sandbox
	// frequently fails to initialize for such a nested spawn (no suid
	// chrome-sandbox, restricted unprivileged user namespaces), and
	// `app.whenReady()` then never resolves — the IM host sees a 10s
	// "handshake timed out" with no child stderr because runAgentRpcCommand
	// runs inside whenReady(). The child renders no untrusted web content,
	// so disabling the sandbox here is safe. `disable-dev-shm-usage` avoids
	// the related /dev/shm-too-small hang on minimal Linux setups.
	if (process.platform === "linux") {
		app.commandLine.appendSwitch("no-sandbox");
		app.commandLine.appendSwitch("disable-dev-shm-usage");
	}
	// CLI mode is agent-driven: keep stderr clean of Electron's dev-time
	// security advisories so callers can rely on stderr being structured
	// NDJSON progress + errors only.
	process.env.ELECTRON_DISABLE_SECURITY_WARNINGS = "true";
}

// app 名字必须在任何 safeStorage 调用之前固定，且开发态与打包版取同一个值：
// safeStorage 按 app 名字定位主密钥，名字分叉会让两侧各持一把密钥，
// 共享 ~/.vetta 时表现为凭据"丢失"并互相覆盖（见 shared/app-identity.ts）。
app.name = APP_RUNTIME_NAME;

let ipcTeardown: IpcTeardown | undefined;
let teardownSchedulerIpc: (() => void) | undefined;
let teardownBatchTasksIpc: (() => void) | undefined;
let stopPresetAutoSync: (() => void) | undefined;
let stopSponsorRefresh: (() => void) | undefined;
let stopWorktreeAutoCleanup: (() => void) | undefined;
let stopWorkingCopyCleanup: (() => void) | undefined;
let localRpcServer: DesktopLocalRpcServerHandle | undefined;
let appMonitorInitializationPromise: Promise<void> | undefined;
let teardownAllIpcRef: typeof import("./ipc/index.js").teardownAllIpc | undefined;
let registerSchedulerIpcRef: typeof import("./ipc/index.js").registerSchedulerIpc | undefined;
let terminalIpcModule: typeof import("./ipc/terminal.js") | undefined;
let sharedRuntimeModule: typeof import("./runtime.js") | undefined;

function ensureAppMonitorInitialized(): Promise<void> {
	appMonitorInitializationPromise ??= import("./app-monitor/app-monitor-service.js").then((module) =>
		module.initializeAppMonitor(),
	);
	return appMonitorInitializationPromise;
}

function attachMainWindowLifecycle(mainWindow: BrowserWindow): void {
	const sendWindowMaximizedChanged = () => {
		mainWindow.webContents.send("vetta:window:maximized-changed", mainWindow.isMaximized());
	};
	mainWindow.on("maximize", sendWindowMaximizedChanged);
	mainWindow.on("unmaximize", sendWindowMaximizedChanged);

	// On macOS: close button hides window (follows macOS platform convention)
	// On Windows/Linux: close button hides to tray
	mainWindow.on("close", (event) => {
		if (isMac) {
			const appAny = app as typeof app & { isQuitting?: boolean };
			if (!appAny.isQuitting) {
				event.preventDefault();
				getMainWindow()?.hide();
				return;
			}
		} else if (getHideToTrayOnClose() && getTray()) {
			const appAny = app as typeof app & { isQuitting?: boolean };
			if (!appAny.isQuitting) {
				event.preventDefault();
				getMainWindow()?.hide();
				rebuildTrayContextMenu();
			}
		}
	});

	mainWindow.on("closed", () => {
		setMainWindow(null);
		if (ipcTeardown) {
			teardownAllIpcRef?.(ipcTeardown);
			ipcTeardown = undefined;
		}
		if (teardownSchedulerIpc) {
			teardownSchedulerIpc();
			teardownSchedulerIpc = undefined;
		}
		if (teardownBatchTasksIpc) {
			teardownBatchTasksIpc();
			teardownBatchTasksIpc = undefined;
		}
		stopWorktreeAutoCleanup?.();
		stopWorktreeAutoCleanup = undefined;
		stopWorkingCopyCleanup?.();
		stopWorkingCopyCleanup = undefined;
		stopSponsorRefresh?.();
		stopSponsorRefresh = undefined;
		if (stopPresetAutoSync) {
			stopPresetAutoSync();
			stopPresetAutoSync = undefined;
		}
	});
}

// Register the vetta:// protocol for pairing invites and other deep links.
// Deferred until after renderer content paint (with isDefaultProtocolClient guard)
// so Windows cold start avoids synchronous HKCU registry writes before app.whenReady().
function registerProtocolClient(): void {
	if (isCliMode) return;
	if (!app.isPackaged && process.platform === "win32") {
		if (!app.isDefaultProtocolClient(PROTOCOL, process.execPath, [devMainEntryPath])) {
			app.setAsDefaultProtocolClient(PROTOCOL, process.execPath, [devMainEntryPath]);
		}
		return;
	}
	if (!app.isDefaultProtocolClient(PROTOCOL)) {
		app.setAsDefaultProtocolClient(PROTOCOL);
	}
}

const windowsTaskbarIdentity = isCliMode ? undefined : initWindowsTaskbarIdentity();

function syncWindowsTaskbarIdentity(): void {
	windowsTaskbarIdentity?.sync().catch((err) => {
		mainLog.warn("failed to sync Windows shortcuts", err);
	});
}

/**
 * 深链入口（`vetta://pair/...` 等）：不解析具体路由，只负责把应用窗口叫回前台。
 * OAuth 回调曾经也走这里，随云服务下线一并移除（ADR-0156）。
 */
function receiveProtocolUrl(rawUrl: string): void {
	void rawUrl;
	const mainWindow = getMainWindow();
	if (mainWindow) {
		if (mainWindow.isMinimized()) mainWindow.restore();
		// loopback 回调时前台是浏览器，只 focus 窗口不足以把应用抢回来。
		if (isMac) app.focus({ steal: true });
		mainWindow.focus();
	}
}

// macOS: app may already be running when protocol URL is opened
app.on("open-url", (event, url) => {
	event.preventDefault();
	receiveProtocolUrl(url);
});

// Windows/Linux: second instance passes URL via argv
const gotSingleLock = isCliMode ? true : app.requestSingleInstanceLock();
if (!isCliMode) {
	pluginPackageOpenQueue.enqueueFromArgv(process.argv);
}

// macOS Finder sends associated files through open-file. The queue holds
// startup events until the window can show the install authorization.
app.on("open-file", (event, filePath) => {
	if (!pluginPackageOpenQueue.enqueue(filePath)) return;
	event.preventDefault();
});

if (!gotSingleLock) {
	app.exit(0);
} else {
	app.on("second-instance", (_event, argv) => {
		const protocolUrl = argv.find((arg) => arg.startsWith(`${PROTOCOL}://`));
		if (protocolUrl) {
			receiveProtocolUrl(protocolUrl);
		}
		pluginPackageOpenQueue.enqueueFromArgv(argv);
		showMainWindow();
	});
	app.whenReady().then(async () => {
		if (cliMode === "ocr") {
			const { parseOcrCliCommand, runOcrCliCommand } = await import("./cli/ocr-command.js");
			const command = parseOcrCliCommand(process.argv);
			const exitCode = command ? await runOcrCliCommand(command) : 1;
			app.exit(exitCode);
			return;
		}

		if (cliMode === "action") {
			const { parseActionCliCommand, runActionCliCommand } = await import("./cli/action-command.js");
			const command = parseActionCliCommand(process.argv);
			const exitCode = command ? await runActionCliCommand(command) : 1;
			app.exit(exitCode);
			return;
		}

		if (cliMode === "pdf") {
			const { parsePdfCliCommand, runPdfCliCommand } = await import("./cli/pdf-command.js");
			const command = parsePdfCliCommand(process.argv);
			const exitCode = command ? await runPdfCliCommand(command) : 1;
			// `app.quit()` does not honour `process.exitCode` reliably on macOS —
			// the graceful-quit flow can race with stdio flush and end up reporting
			// 0. Use `app.exit()` for headless one-shot CLI invocations.
			app.exit(exitCode);
			return;
		}

		if (cliMode === "help") {
			const { runHelpCliCommand } = await import("./cli/help-command.js");
			const exitCode = runHelpCliCommand();
			app.exit(exitCode);
			return;
		}

		if (cliMode === "agent-rpc") {
			// agent-rpc 子进程会发出 LLM 网络请求；macOS 15 Local Network
			// Privacy 在 socket 层拦截 Node 默认 fetch 对 192.168.x / 10.x
			// 等私网地址的访问，OpenAI/Anthropic SDK 在这种情况下只能抛
			// "Connection error."。必须复用主进程对话页同款的两步规避：
			// 先触发 TCC 探针让 com.vetta.desktop 拿到 LAN 授权，再把
			// globalThis.fetch 换成 electron.net.fetch（Chromium 网络栈，
			// 不被 LNP 拦截）。PDF / OCR CLI 不需要这条，因为它们不发
			// 跨进程网络请求。
			registerLocalNetworkAccess();
			installChromiumFetchForMain();
			const [{ setClientVersion }, { parseAgentRpcCommand, runAgentRpcCommand }] = await Promise.all([
				import("@vetta/ai"),
				import("./cli/agent-rpc-command.js"),
			]);
			setClientVersion(getAppVersion());
			const exitCode = await runAgentRpcCommand(parseAgentRpcCommand(process.argv) ?? []);
			app.exit(exitCode);
			return;
		}

		const { setClientVersion } = await import("@vetta/ai");
		setClientVersion(getAppVersion());

		mainLog.info("diagnostics log", getDiagnosticsLogPath());
		mainLog.info("ready", {
			isPackaged: app.isPackaged,
			appPath: app.getAppPath(),
			resourcesPath: process.resourcesPath,
			execPath: process.execPath,
			argv: process.argv,
		});

		// 在创建任何窗口/托盘菜单之前同步定语言：读 desktop-config.language
		//（system | zh | en；缺省 = system）。托盘菜单与系统通知据此取文案（ADR-0031）。
		initAppLanguage();
		// 必须在 initAppLanguage 之后：菜单文案在构建期解析。不装配则 mac 会沿用
		// Electron 默认菜单，打包版把 Reload / DevTools 直接暴露给终端用户。
		const { installApplicationMenu } = await import("./app-menu.js");
		installApplicationMenu();
		// 必须在 createWindow 之前注册：renderer preload 一加载就 sendSync 取初值，
		// 若晚于 createWindow 注册会与异步 page-load 抢跑、读到 undefined 回落错语言（首帧闪）。
		// i18n IPC 与具体窗口无关（广播给全部窗口），故脱离 registerAllIpc 独立早注册、app 级常驻。
		const [{ registerI18nIpc }, { registerUiZoomIpc }, { registerAppIconIpc }] = await Promise.all([
			import("./ipc/i18n.js"),
			import("./ipc/ui-zoom.js"),
			import("./ipc/app-icon.js"),
		]);
		registerI18nIpc();
		registerUiZoomIpc();
		registerAppIconIpc(syncWindowsTaskbarIdentity);
		const appLifecycle = registerAppLifecycleIpc({
			onRendererSuspensionBlocked: (blocked) => setRendererSuspensionBlocked(blocked),
			onRendererBootPainted: () => markMainWindowBootPainted(),
			onRendererIpcReady: () => markMainWindowRendererReady(),
		});

		// 必须放在 whenReady 之后：早于 ready 调用时主进程 bundle identity
		// 尚未在 launchd/TCC 子系统注册，syscall 关联不到 com.vetta.desktop，
		// 探针白发。
		registerLocalNetworkAccess();

		// 走 Chromium 网络栈替代 Node undici，绕过 macOS 15 LNP 对裸 socket 的拦截。
		// 必须在 ready 之后调用（net.fetch 依赖 session）。
		installChromiumFetchForMain();
		const [pluginProtocol, themeProtocol, appAssetProtocol, mediaProtocol, fileProtocol] = await Promise.all([
			import("./plugins/plugin-protocol.js"),
			import("./themes/theme-protocol.js"),
			import("./app-asset-protocol.js"),
			import("./media-protocol.js"),
			import("./file-protocol.js"),
		]);
		pluginProtocol.registerPluginProtocols();
		themeProtocol.registerThemeProtocol();
		appAssetProtocol.registerAppAssetProtocol();

		// 媒体流协议 handler（scheme 已在 ready 前声明特权）
		mediaProtocol.registerMediaProtocolHandler();
		// 静态文件协议 handler（ADR-0027）
		fileProtocol.registerFileProtocolHandler();

		// 开发模式每次启动先清空 HTTP 缓存。插件资源的 remoteEntry.js 文件名固定，
		// Chromium 可能跨重启复用旧 chunk；但 clearCache() 会中断已经开始的网络请求，
		// 因此必须在创建窗口、加载 Vite renderer 之前完成。打包版使用版本化资源，不清缓存。
		// 协议响应的 no-store 继续作为插件开发资源的第二层保证。
		const rendererBootStartedAt = Date.now();
		const { startRendererAfterSessionPreparation } = await import("./renderer-startup.js");
		const mainWindow = await startRendererAfterSessionPreparation({
			resetDevelopmentCache: app.isPackaged ? undefined : () => session.defaultSession.clearCache(),
			startRenderer: () => {
				// 直接加载真实 renderer，但先保持窗口隐藏。renderer 恢复持久化主题并绘制
				// theme-ui 启动骨架后通知主进程，再显示窗口，避免独立启动页与最终主题脱节。
				const win = createWindow();
				attachMainWindowLifecycle(win);
				void loadMainWindow(win);
				return win;
			},
		});
		const remoteDesktopTarget = process.env.VETTA_REMOTE_DESKTOP_SIGNALING_URL;
		const remoteDesktopToken = process.env.VETTA_REMOTE_DESKTOP_PAIRING_TOKEN;
		if (remoteDesktopTarget && remoteDesktopToken) {
			void import("./remote-control/desktop-remote-desktop-host.js")
				.then(({ startDesktopRemoteDesktopHost }) =>
					startDesktopRemoteDesktopHost({
						signalingUrl: remoteDesktopTarget,
						pairingToken: remoteDesktopToken,
						inputEnabled: process.env.VETTA_REMOTE_DESKTOP_INPUT_ENABLED === "true",
						appRoot,
						isPackaged: app.isPackaged,
						devServerUrl: process.env.VETTA_DESKTOP_DEV_URL,
					}),
				)
				.catch((error: unknown) => {
					mainLog.error("remote desktop host failed to start", error);
				});
		}
		const rendererBootPaintPromise = appLifecycle.waitForRendererBootPaint();
		const rendererContentPaintPromise = appLifecycle.waitForRendererContentPaint();
		void rendererBootPaintPromise.then((result) => {
			if (mainWindow.isDestroyed()) return;
			// 被安装器重启时应用不是活动应用（ShipIt 以守护进程身份拉起），
			// 窗口 show() 出不来，用户以为没重启。仅这一种情况主动抢焦点。
			if (consumePendingUpdateRelaunch(getVettaHomePath()) && isMac) {
				app.focus({ steal: true });
			}
			// Windows: first ShowWindow may be swallowed by STARTUPINFO SW_HIDE
			// from an older version launcher; revealMainWindow double-shows on win32.
			revealMainWindow(mainWindow);
			mainLog.info("renderer boot frame visible", {
				durationMs: Date.now() - rendererBootStartedAt,
				result,
			});
		});

		// 提前发现系统插件（ADR-0024）：填充 id 集合供协议解析，staging 不完整时早告警。
		const pluginCatalog = await import("./plugins/plugin-catalog.js");
		pluginCatalog.discoverSystemPlugins();

		// 旧 contributes.settings 值搬进插件私有存储（ADR-0105）；只在首次启动做一次。
		void import("./plugins/plugin-legacy-settings-migration.js").then(({ migrateLegacyPluginSettings }) =>
			migrateLegacyPluginSettings(mainLog),
		);

		// 升级时把 Agent Team 数据迁移为普通会话与技能（ADR-0184）；会话列表与打开会话等它完成。
		void import("./agent-team-retirement/agent-team-retirement-startup.js").then(({ whenLegacyAgentDataRetired }) =>
			whenLegacyAgentDataRetired(),
		);

		const initializeSandbox = async (): Promise<void> => {
			const sandboxProbeStartedAt = Date.now();
			const { initializeSandboxCapability } = await import("./sandbox/capability.js");
			const capability = await initializeSandboxCapability();
			mainLog.info("sandbox startup probe", capability, { durationMs: Date.now() - sandboxProbeStartedAt });
		};
		// sandbox 会在首次请求 sandbox mode 时按需探测；主动预热放到真实内容绘制后，
		// 避免与 renderer 首屏和会话恢复竞争。

		// 开发模式下覆盖 About 面板信息，避免显示 Electron 框架版本
		if (!app.isPackaged) {
			const appVersion = getAppVersion();
			app.setAboutPanelOptions({
				applicationName: "Vetta",
				applicationVersion: appVersion,
				version: "",
			});
		}

		// Theme IPC
		ipcMain.handle("vetta:theme:set", (_event, mode: string) => {
			nativeTheme.themeSource = mode as "system" | "light" | "dark";
			const mainWindow = getMainWindow();
			if (mainWindow) {
				const isDark = mode === "dark" || (mode === "system" && nativeTheme.shouldUseDarkColors);
				mainWindow.setVibrancy(isDark ? "sidebar" : "sidebar");
			}
		});

		ipcMain.handle("vetta:theme:get-native", () => {
			return {
				source: nativeTheme.themeSource,
				shouldUseDarkColors: nativeTheme.shouldUseDarkColors,
			};
		});

		nativeTheme.on("updated", () => {
			const mainWindow = getMainWindow();
			if (mainWindow) {
				if (!isMac) {
					mainWindow.setBackgroundColor(nativeTheme.shouldUseDarkColors ? "#161616" : "#f5f5f7");
				}
				mainWindow.webContents.send("vetta:theme:native-changed", {
					shouldUseDarkColors: nativeTheme.shouldUseDarkColors,
				});
			}
		});

		ipcMain.handle("vetta:shell:show-in-folder", async (_event, fullPath: string) => {
			await shell.openPath(fullPath);
		});

		ipcMain.handle("vetta:shell:show-item-in-folder", (_event, fullPath: string) =>
			revealItemInFolder(fullPath, (path) => shell.showItemInFolder(path)),
		);

		ipcMain.handle("vetta:shell:open-external", async (_event, url: string) => {
			await openExternalUrl(url);
		});

		ipcMain.handle("vetta:window:minimize", () => {
			getMainWindow()?.minimize();
		});

		ipcMain.handle("vetta:window:maximize", () => {
			const mainWindow = getMainWindow();
			if (mainWindow?.isMaximized()) {
				mainWindow.unmaximize();
			} else {
				mainWindow?.maximize();
			}
		});

		ipcMain.handle("vetta:window:close", () => {
			getMainWindow()?.close();
		});

		ipcMain.handle("vetta:window:is-maximized", () => {
			return getMainWindow()?.isMaximized() ?? false;
		});

		ipcMain.handle("vetta:window:toggle-always-on-top", () => {
			const mainWindow = getMainWindow();
			if (!mainWindow) return false;
			const next = !mainWindow.isAlwaysOnTop();
			mainWindow.setAlwaysOnTop(next);
			return next;
		});

		ipcMain.handle("vetta:window:is-always-on-top", () => {
			return getMainWindow()?.isAlwaysOnTop() ?? false;
		});

		// 截取窗口内指定区域（DIP 坐标）为 PNG 并经保存对话框落盘。
		// 供「移动UI预览」插件导出渲染图：iframe 内容跨源，渲染端画不出来，
		// 只能由 Chromium 合成器整体截屏。返回保存路径，取消返回 null。
		ipcMain.handle(
			"vetta:window:capture-region",
			async (
				event,
				rect: { x: number; y: number; width: number; height: number },
				defaultFileName: string,
			): Promise<string | null> => {
				const win = getMainWindow();
				if (!win) return null;
				const image = await event.sender.capturePage({
					x: Math.max(0, Math.round(rect.x)),
					y: Math.max(0, Math.round(rect.y)),
					width: Math.max(1, Math.round(rect.width)),
					height: Math.max(1, Math.round(rect.height)),
				});
				const { canceled, filePath } = await dialog.showSaveDialog(win, {
					defaultPath: join(app.getPath("downloads"), defaultFileName),
					filters: [{ name: "PNG", extensions: ["png"] }],
				});
				if (canceled || !filePath) return null;
				await writeFile(filePath, image.toPNG());
				return filePath;
			},
		);

		ipcMain.handle("vetta:tray:set-quit-behavior", (_event, hideToTray: boolean) => {
			setHideToTrayOnClose(hideToTray);
		});

		ipcMain.handle("vetta:tray:get-quit-behavior", () => {
			return getHideToTrayOnClose();
		});

		ipcMain.handle("vetta:tray:set-tooltip", (_event, tooltip: string) => {
			getTray()?.setToolTip(tooltip);
		});

		// Dock 图标按用户在「设置 → 外观 → 应用图标」里的选择套用（开发态默认图标用 icon-dock.png）。
		if (process.platform === "darwin") {
			const { applyAppIcon } = await import("./app-icon/app-icon-service.js");
			applyAppIcon();
		}

		// 默认「对话」项目目录：保证一直存在。
		// 顺带把 in-tree session 目录（<cwd>/.vetta/sessions）也建好，
		// 让默认项目走与批量项目一致的会话布局，避免设备相关的编码路径。
		try {
			await mkdir(join(getVettaHomePath(), "conversation", ".vetta", "sessions"), { recursive: true });
		} catch (err) {
			mainLog.error("failed to ensure default conversation dir", err);
		}
		// im-gateway 独立 cwd（ADR-0005）：跟桌面「对话」物理分家。先把空目录建好，
		// 这样 sidecar 启动前 desktop 的 Claw tab 也能正常 listSessions（拿到空列表）。
		try {
			await mkdir(join(getVettaHomePath(), "im-gateway", "conversation", ".vetta", "sessions"), {
				recursive: true,
			});
		} catch (err) {
			mainLog.error("failed to ensure im-gateway conversation dir", err);
		}

		// 托管运行时(ADR-0011):首启从内置 vendor 拷贝 node/python 到 ~/.vetta/runtimes,
		// 再把它们 + 国内镜像源注入全局 process.env。必须早于 getImHost().bootstrap()——
		// 快速应用已经存在的托管运行时路径；vendor seed、系统探测和 shim 修复放到
		// 首帧之后执行，避免这些维护工作阻塞窗口出现。
		const { getRuntimeManager } = await import("./runtimes/manager.js");
		const runtimeManager = getRuntimeManager();
		runtimeManager.applyEnv();
		// 应用代理紧跟托管运行时的 env 注入：它既装 Provider 传输解析器，也写代理
		// 环境变量，必须早于 im sidecar bootstrap 和任何模型请求。
		try {
			const { refreshDesktopProxy } = await import("./proxy/proxy-host.js");
			await refreshDesktopProxy();
		} catch (err) {
			mainLog.error("failed to apply application proxy", err);
		}
		const initializeManagedRuntimeAndCli = async (): Promise<void> => {
			try {
				const runtimeStartedAt = Date.now();
				await runtimeManager.initialize();
				runtimeManager.applyEnv();
				mainLog.info("runtime startup initialization complete", { durationMs: Date.now() - runtimeStartedAt });
			} catch (err) {
				mainLog.error("runtime manager init failed", err);
			}

			try {
				const [{ ensureDevCliShim, ensureDevVettaCliShim, ensureVettaCommandShim }, { persistVettaCliPaths }] =
					await Promise.all([import("./dev-cli-shim.js"), import("./ipc/fs.js")]);
				let vettaAppPath: string;
				let vettaCliPath: string;
				if (app.isPackaged) {
					vettaAppPath = process.execPath;
					vettaCliPath = packagedCliAppPath;
				} else {
					vettaAppPath = await ensureDevCliShim({
						appRoot,
						electronPath: process.execPath,
						mainEntryPath: devMainEntryPath,
					});
					vettaCliPath = await ensureDevVettaCliShim({
						appRoot,
						cliAppRoot: join(appRoot, "..", "cli-host"),
					});
				}
				process.env.VETTA_DESKTOP_EXE = vettaAppPath;
				process.env.VETTA_CLI_APP_PATH = vettaCliPath;
				await ensureVettaCommandShim(vettaCliPath);
				await persistVettaCliPaths({ vettaAppPath, vettaCliAppPath: vettaCliPath });
			} catch (err) {
				mainLog.error("failed to install vetta CLI paths", err);
			}
		};

		const [
			{ ActionApprovalBroker },
			runtimeModule,
			terminalIpc,
			swarmActivityModule,
			{ initializeDesktopBatchTaskService },
			{ initializeDesktopSchedulerService },
			{ createDesktopSchedulerDependencies },
			{ createAppActionSystem },
			{ PluginActionService },
			{ RemotePluginCallBridge },
			{ RemotePluginViewsHost },
			{ getDesktopRemoteAccessManager },
			{ startDesktopRemoteDesktopHost },
		] = await Promise.all([
			import("./app-actions/approval-broker.js"),
			import("./runtime.js"),
			import("./ipc/terminal.js"),
			import("./swarm/swarm-activity.js"),
			import("./batch-tasks/batch-task-service.js"),
			import("./scheduler/scheduler-service.js"),
			import("./scheduler/desktop-scheduler-wiring.js"),
			import("./app-actions/index.js"),
			import("./plugins/plugin-action-service.js"),
			import("./remote-control/remote-plugin-call.js"),
			import("./remote-control/remote-plugin-views.js"),
			import("./remote-control/desktop-remote-access-instance.js"),
			import("./remote-control/desktop-remote-desktop-host.js"),
		]);
		// 加载模块期间窗口可能已被关闭，必须在加载完成之后再判断。
		if (mainWindow.isDestroyed()) return;
		terminalIpcModule = terminalIpc;
		sharedRuntimeModule = runtimeModule;
		const actionApprovalBroker = new ActionApprovalBroker(mainWindow.webContents);
		const desktopSwarmActivity = swarmActivityModule.getDesktopSwarmActivity();
		setRendererSuspensionBlocker(
			() =>
				(runtimeModule.peekSharedRuntime()?.getRunningSessionPaths().length ?? 0) > 0 ||
				desktopSwarmActivity.hasWorking() ||
				terminalIpc.hasActiveTerminals() ||
				actionApprovalBroker.hasPendingRequests(),
		);
		setRendererSuspendedListener(() => {
			ipcTeardown?.reclaimIdleSpeechInput();
			void Promise.allSettled([
				import("./ipc/markdown.js").then(({ reclaimMarkdownIdleMemory }) => reclaimMarkdownIdleMemory()),
				ipcTeardown?.reclaimIdleSessions(),
				import("./agent-runtime/composition.js").then(({ reclaimDesktopRuntimeIdleMemory }) =>
					reclaimDesktopRuntimeIdleMemory(),
				),
			]).catch((error: unknown) => {
				mainLog.warn("main idle memory reclamation failed", error);
			});
		});
		runtimeModule.onSharedRuntimeCreated((runtime) => {
			runtime.onRunningChanged((_sessionPath, running) => {
				if (running) wakeSuspendedMainWindowRenderer();
			});
		});
		const getSharedRuntime = runtimeModule.getSharedRuntime;
		const batchTaskService = initializeDesktopBatchTaskService(getSharedRuntime);
		// 批量项目元数据参与恢复会话的 scenario 判定，需要尽早加载；初始化 Promise
		// 本身不作为 appLifecycle ready 的门闩。
		const batchTaskReadyPromise = batchTaskService.initialize();
		const schedulerService = initializeDesktopSchedulerService(createDesktopSchedulerDependencies(getSharedRuntime));
		const actionSystem = createAppActionSystem(actionApprovalBroker);
		const pluginActionService = new PluginActionService(mainWindow.webContents, actionSystem.catalog);
		// 手机渲染插件的工具调用视图（ADR-0173）：槽位清单由渲染进程推来，这里只缓存；
		// 没有手机在线时不订阅任何东西。
		const remotePluginCalls = new RemotePluginCallBridge({
			send: (channel, request) => mainWindow.webContents.send(channel, request),
		});
		const remotePluginViews = new RemotePluginViewsHost({
			listPlugins: pluginCatalog.listPlugins,
			devReloadToken: (pluginId) => pluginCatalog.pluginDevLinkService.getReloadToken(pluginId),
			hostRoot: join(appRoot, app.isPackaged ? "" : "dist", "plugin-view-host"),
			onPluginsChanged: pluginCatalog.onPluginsChanged,
			calls: remotePluginCalls,
		});
		// 手机接入：这里只构造，不开端口、不连中继。restore() 读到已配对设备才会
		// 真正启动，没有手机时桌面端零负担。
		const remoteAccessManager = getDesktopRemoteAccessManager(
			process.env.VETTA_REMOTE_RELAY_BASE_URL ?? DEFAULT_REMOTE_RELAY_BASE_URL,
			process.env.VETTA_REMOTE_DESKTOP_SIGNALING_URL && process.env.VETTA_REMOTE_DESKTOP_PAIRING_TOKEN
				? undefined
				: {
						start: ({ relayBaseUrl, pairingId, desktopSecret, screenOnDemand }) =>
							startDesktopRemoteDesktopHost({
								signalingTarget: `${relayBaseUrl}/v2/desktop/${pairingId}/host#pairing=${encodeURIComponent(desktopSecret)}`,
								// Started only for a phone allowed to control this desktop in Settings.
								inputEnabled: true,
								screenOnDemand,
								appRoot,
								isPackaged: app.isPackaged,
								devServerUrl: process.env.VETTA_DESKTOP_DEV_URL,
							}),
					},
			{
				get: (actionId) => actionSystem.catalog.get(actionId),
				run: (actionId, input, context) => actionSystem.runtime.run(actionId, input, context),
			},
			process.env.VETTA_REMOTE_RELAY_BASE_URL ? [] : LEGACY_REMOTE_RELAY_BASE_URLS,
			remotePluginViews,
		);

		// Register IPC handlers
		const ipcIndex = await import("./ipc/index.js");
		teardownAllIpcRef = ipcIndex.teardownAllIpc;
		registerSchedulerIpcRef = ipcIndex.registerSchedulerIpc;
		ipcTeardown = ipcIndex.registerAllIpc(mainWindow.webContents, {
			actionApprovalBroker,
			pluginActionService,
			remoteAccessManager,
			remotePluginViews: { views: remotePluginViews, calls: remotePluginCalls },
		});
		teardownBatchTasksIpc = ipcIndex.registerBatchTasksIpc(
			mainWindow.webContents,
			batchTaskService,
			batchTaskReadyPromise,
		);
		// 知识库手动操作 IPC 只做桥接，先注册以保证 renderer 不会遇到缺失 handler；
		// 后台 poller 等真实内容绘制后再启动。
		const { registerKnowledgeIpc } = await import("./knowledge/ipc.js");
		registerKnowledgeIpc();
		appLifecycle.markReady();
		pluginPackageOpenQueue.connect(() => {
			showMainWindow().webContents.send(PLUGIN_PACKAGE_OPEN_EVENT);
		});
		void remoteAccessManager.restore().catch((error: unknown) => {
			mainLog.error("remote access restore failed", error);
		});
		// 睡眠醒来时，之前的中继连接多半已经断了却不自知；立即重连，不等静默超时。
		powerMonitor.on("resume", () => remoteAccessManager.reconnectRelays());
		if (!app.isPackaged) {
			void import("./plugins/plugin-dev-bootstrap.js")
				.then(({ startConfiguredPluginDevWatches }) => startConfiguredPluginDevWatches(appRoot))
				.then(({ ready, failures }) => {
					if (ready.length > 0) {
						mainLog.info("plugin development sessions ready", {
							plugins: ready.map((project) => project.id),
						});
					}
					if (failures.length > 0) {
						mainLog.error("some configured plugin development sessions failed", {
							failures: failures.map(({ project, error }) => ({
								pluginId: project.id,
								projectDir: project.projectDir,
								error: error.message,
							})),
						});
					}
				})
				.catch((error: unknown) => {
					mainLog.error("failed to start configured plugin development sessions", error);
				});
		}

		app.on("activate", () => {
			showMainWindow();
		});

		// 本地 RPC 与 scheduler 可能在窗口内容完成前收到外部请求，保持尽早启动；
		// 它们位于 markReady 之后，不再构成 renderer 的全局门闩。
		void (async () => {
			try {
				const [{ startDesktopLocalRpcServer }, { getLocalRpcServerEndpointFilePath }, { createActionRpcRuntime }] =
					await Promise.all([
						import("./local-rpc/server.js"),
						import("./local-rpc/endpoint-file.js"),
						import("./app-actions/rpc.js"),
					]);
				let debug: ReturnType<typeof import("./app-debug/rpc.js").createDebugRpcRuntime> | undefined;
				if (!app.isPackaged) {
					const [{ createAppDebugRuntime }, debugRpcModule] = await Promise.all([
						import("./app-debug/index.js"),
						import("./app-debug/rpc.js"),
					]);
					debug = debugRpcModule.createDebugRpcRuntime(
						createAppDebugRuntime({ rendererCdp, requestQuit: () => app.quit() }),
					);
				}
				const server = await startDesktopLocalRpcServer(
					{
						actions: createActionRpcRuntime(actionSystem.runtime),
						debug,
					},
					{
						endpointFilePath: getLocalRpcServerEndpointFilePath(),
					},
				);
				localRpcServer = server;
				mainLog.info("local RPC server ready", {
					transport: server.endpoint.transport,
					url: server.endpoint.url,
					debugEnabled: !app.isPackaged,
				});
			} catch (err: unknown) {
				mainLog.error("failed to start local RPC server", err);
			}
		})();

		if (teardownSchedulerIpc) {
			teardownSchedulerIpc();
			teardownSchedulerIpc = undefined;
		}
		void import("./scheduler/scheduler.js")
			.then(({ initScheduler }) => initScheduler())
			.then(() => {
				const win = getMainWindow();
				if (win) {
					teardownSchedulerIpc = registerSchedulerIpcRef?.(win.webContents, schedulerService);
				}
			});

		void rendererContentPaintPromise
			.then((contentPaintResult) => {
				if (mainWindow.isDestroyed()) return;
				mainLog.info("renderer content frame visible", {
					durationMs: Date.now() - rendererBootStartedAt,
					result: contentPaintResult,
				});

				// 协议注册、任务栏快捷方式同步、系统托盘与图片缓存清理均放到首屏内容绘制后，
				// 避免在 cold start 关键路径上产生注册表/文件系统 I/O 与原生 UI 创建开销。
				registerProtocolClient();
				syncWindowsTaskbarIdentity();
				createTray();
				void Promise.all([
					import("./app-icon/app-icon-service.js"),
					import("./app-icon/plugin-app-icon-sync.js"),
				]).then(([{ refreshPluginAppIcon }, { followPluginAppIcon }]) =>
					followPluginAppIcon(() => {
						void refreshPluginAppIcon().then((changed) => {
							if (changed) syncWindowsTaskbarIdentity();
						});
					}),
				);
				void import("./image-cache/image-cache-service.js").then(({ cleanupOldImageCaches }) =>
					cleanupOldImageCaches(),
				);

				// 共享 runtime 懒初始化 + 应用级 MCP 预热放在首屏内容绘制后，避免阻塞 markReady()。
				ipcTeardown?.warmSessionRuntime();
				void import("./agent-runtime/composition.js").then(({ prewarmDesktopApplicationMcp }) =>
					prewarmDesktopApplicationMcp(),
				);

				// 预设服务商模型列表每 12 小时自动同步一次，延后到首屏内容绘制后启动。
				if (!stopPresetAutoSync) {
					void import("./models/presets/sync.js").then(({ startPresetModelsAutoSync }) => {
						stopPresetAutoSync ??= startPresetModelsAutoSync();
					});
				}

				// 赞助配置来自 vetta-community，后台更新，不影响首屏。
				void import("./sponsors/sponsor-host.js").then(({ getSponsorService }) => {
					stopSponsorRefresh ??= getSponsorService().start();
				});

				// 按「设置 → 存储」里的规则自动清理 Vetta 建的 worktree（#165）；首次在启动两分钟后。
				void import("./worktrees/worktree-auto-cleanup-host.js").then(({ startDesktopWorktreeAutoCleanup }) => {
					stopWorktreeAutoCleanup ??= startDesktopWorktreeAutoCleanup();
				});
				// 蜂群工蜂的工作副本同样只增不减：删掉长期没用、又没有未落地改动的。
				void Promise.all([
					import("./working-copies/desktop-working-copies.js"),
					import("./working-copies/working-copy-cleanup.js"),
				]).then(([{ getDesktopWorkingCopies }, { startWorkingCopyCleanup }]) => {
					stopWorkingCopyCleanup ??= startWorkingCopyCleanup(getDesktopWorkingCopies());
				});

				// 语音识别宿主（Windows 上加载 sherpa-onnx DLL + Zipformer 权重）改为按需拉起：
				// 首次点击语音输入时由 start() 初始化，录音结束后空闲 5 分钟或窗口挂起时自动回收，
				// 避免未使用语音输入的用户常驻 100-300 MB 原生权重内存。

				// App Monitor 是纯旁路能力：迁移和历史统计读取不得阻塞 renderer 或业务 IPC。
				void ensureAppMonitorInitialized().catch((error: unknown) => {
					mainLog.warn("app monitor background initialization failed", error);
				});

				const deferredStartupTimer = setTimeout(() => {
					void Promise.all([initializeManagedRuntimeAndCli(), initializeSandbox()]).catch((error: unknown) => {
						mainLog.error("deferred startup initialization failed", error);
					});
				}, 500);
				deferredStartupTimer.unref?.();

				void import("./pet-window.js").then(({ initializePetWindow }) => initializePetWindow());
				void import("./pet/pet-idle-guard.js").then(({ startPetIdleGuard }) => startPetIdleGuard());
				// Appshot：据配置启停「双键同按」手势监听。
				void import("./ipc/appshot.js")
					.then(({ syncAppshotGesture }) => syncAppshotGesture())
					.catch((err) => {
						mainLog.error("failed to sync appshot gesture", err);
					});

				// 启动 Updater：绑定主窗口并在打包环境后台检查一次
				void import("./updater.js").then(({ runUpgradeE2e, updaterService }) => {
					updaterService.setMainWindow(mainWindow);
					void updaterService.onAppReady();
					void runUpgradeE2e();
				});

				void import("./knowledge/poller.js")
					.then(({ reloadKnowledgePoller }) => reloadKnowledgePoller())
					.catch((err) => {
						mainLog.error("failed to start knowledge poller:", err);
					});

				// Bootstrap IM bridge subsystem (im-gateway sidecar). Errors during
				// bootstrap are non-fatal — IM is an opt-in feature and the rest of
				// the desktop-app must keep working.
				void import("./im-host/index.js")
					.then(({ getImHost }) => getImHost().bootstrap())
					.catch((err: unknown) => {
						mainLog.error("im-host bootstrap failed", err);
					});
			})
			.catch((error: unknown) => {
				mainLog.error("post-renderer startup failed", error);
			});
	});
}

app.on("window-all-closed", () => {
	if (isCliMode) return;
	if (process.platform !== "darwin") {
		app.quit();
	}
});

// Critical: ensure IM sidecar is killed before the main process exits.
// 先发起 Knowledge 中止，再等待本地 RPC 关闭。进行中的 `knowledge.manage`
// Action 会因 Session abort 自然结束，避免 server.close() 等待活动请求而与
// Knowledge shutdown 形成环形等待。
// 清理实现注册到 quit-cleanup 模块，更新安装路径会在把控制权交给 Squirrel.Mac
// 之前先调用它——原因见该模块的注释。
setQuitCleanup(async () => {
	mainLog.info("quit cleanup started");
	// 远程 SSH 监听、端口转发巡检与连接最先同步中止：既不让本地 ssh / helper / 转发子进程
	// 残留，也立刻解除可能卡在 SSH I/O 或口令等待上的远程访问、会话创建与 disposeSharedRuntime。
	const [
		{ disposeAllRemoteDirectoryWatchers },
		{ disposeSshPortForwardService },
		{ disposeSshRuntime },
		{ shutdownDesktopRemoteAccess },
		{ stopDesktopRemoteDesktopHost },
		{ shutdownKnowledgePoller },
		{ stopAllUiohookConsumers },
		{ stopAllPluginDevWatches },
		{ stopAllPluginSpawns },
	] = await Promise.all([
		import("./ipc/fs.js"),
		import("./ssh/port-forward-service.js"),
		import("./ssh/ssh-runtime.js"),
		import("./remote-control/desktop-remote-access-instance.js"),
		import("./remote-control/desktop-remote-desktop-host.js"),
		import("./knowledge/poller.js"),
		import("./uiohook-gestures.js"),
		import("./plugins/plugin-dev-watch.js"),
		import("./plugins/command-spawner.js"),
	]);
	disposeAllRemoteDirectoryWatchers();
	disposeSshPortForwardService();
	disposeSshRuntime();
	await shutdownDesktopRemoteAccess();
	await stopDesktopRemoteDesktopHost();
	sharedRuntimeModule?.beginSharedRuntimeShutdown();
	const knowledgeShutdown = shutdownKnowledgePoller();
	if (teardownSchedulerIpc) {
		teardownSchedulerIpc();
		teardownSchedulerIpc = undefined;
	}
	if (teardownBatchTasksIpc) {
		teardownBatchTasksIpc();
		teardownBatchTasksIpc = undefined;
	}
	stopWorktreeAutoCleanup?.();
	stopWorktreeAutoCleanup = undefined;
	stopWorkingCopyCleanup?.();
	stopWorkingCopyCleanup = undefined;
	stopSponsorRefresh?.();
	stopSponsorRefresh = undefined;
	if (stopPresetAutoSync) {
		stopPresetAutoSync();
		stopPresetAutoSync = undefined;
	}

	// 退出前注销全部全局键盘监听消费者（appshot 双键同按）。
	// 必须等它完成：uiohook worker 要自己跑完 uIOhook.stop()，否则进程退出时
	// uiohook-napi 的 env cleanup hook 会 SIGTRAP（macOS「意外退出」弹窗）。
	const uiohookShutdown = stopAllUiohookConsumers();

	// 停掉插件开发会话和插件命令拉起的长驻进程。
	stopAllPluginDevWatches();
	stopAllPluginSpawns();

	// 终端里跑着的东西同样是我们拉起来的进程，退出时必须收掉：不收的话用户看到应用关了、
	// 面板没了，dev server 还占着端口在后台跑。同步、且排在所有 await 之前——后面任何
	// 一步卡住，都不该连累到「关掉我启动的进程」这件事。
	terminalIpcModule?.disposeAllTerminals();

	const consumerShutdownResults = await Promise.allSettled([
		import("./scheduler/scheduler.js").then(({ shutdownScheduler }) => shutdownScheduler()),
		import("./batch-tasks/batch-task-executor.js").then(({ shutdownBatchTaskExecutor }) =>
			shutdownBatchTaskExecutor(),
		),
		import("./browser-automation/index.js").then(({ shutdownBrowserAutomationService }) =>
			shutdownBrowserAutomationService(),
		),
		import("./abilities/open-marketplace/open-marketplace-mcp-runtime-host.js").then(
			({ stopAllOpenMarketplaceMcpRuntimes }) => stopAllOpenMarketplaceMcpRuntimes(),
		),
		knowledgeShutdown,
		uiohookShutdown,
	]);
	for (const result of consumerShutdownResults) {
		if (result.status === "rejected") {
			mainLog.error("agent consumer shutdown failed", result.reason);
		}
	}

	const { getImHost } = await import("./im-host/index.js");
	const host = getImHost();
	if (host.getStatus().sidecarPid) {
		try {
			await host.shutdownForQuit();
		} catch (err) {
			mainLog.error("im-host shutdown failed", err);
		}
	}
	// 退出前统一释放共享 RuntimeHost 持有的所有 session 文件锁，
	// 避免 .lock 残留，下次启动还要靠 stale-detection 才能回收。
	if (localRpcServer) {
		try {
			await localRpcServer.close();
		} catch (err) {
			mainLog.error("local RPC server shutdown failed", err);
		}
		localRpcServer = undefined;
	}
	if (sharedRuntimeModule) {
		try {
			await sharedRuntimeModule.disposeSharedRuntime();
		} catch (err) {
			mainLog.error("disposeSharedRuntime failed", err);
		}
	}
	try {
		await ensureAppMonitorInitialized();
		const { shutdownAppMonitor } = await import("./app-monitor/app-monitor-service.js");
		await shutdownAppMonitor();
	} catch (err) {
		mainLog.warn("app monitor shutdown failed", err);
	}
	mainLog.info("quit cleanup finished");
});

// `before-quit` runs before window destruction, giving us a hook to wait on
// graceful child shutdown.
//
// 清理已由更新安装路径跑过时必须直通：那条路径需要标准的 Electron 退出流程，
// 硬 exit 会抢在 Squirrel.Mac 拉起 ShipIt 之前打死进程（见 quit-cleanup.ts）。
app.on("before-quit", async (event) => {
	if (isCliMode) return;
	await executeBeforeQuit({
		preventDefault: () => event.preventDefault(),
		markQuitting: () => {
			(app as typeof app & { isQuitting?: boolean }).isQuitting = true;
		},
		hideWindows: () => {
			for (const win of BrowserWindow.getAllWindows()) {
				if (!win.isDestroyed()) win.hide();
			}
		},
		onTimeout: (timeoutMs) => {
			mainLog.warn("quit cleanup timed out; forcing exit", { timeoutMs });
		},
		exit: (code) => app.exit(code),
	});
});
