import type { Transport } from "@vetta/ai";
import type { GitToolStatus, RuntimeStatus, RuntimesStatus, RuntimeType } from "../../main/runtimes/types.js";
import type { UserMessageClipboardPasteResult, UserMessageClipboardWriteRequest } from "../../shared/clipboard.js";

export interface DesktopShellApi {
	showInFolder(fullPath: string): Promise<void>;
	/** 在系统文件管理器里定位该路径；路径不存在时返回 false。 */
	showItemInFolder(fullPath: string): Promise<boolean>;
	openExternal(url: string): Promise<void>;
}

export interface DesktopClipboardApi {
	/**
	 * 把单张图片写入系统剪贴板。普通文本直接用 renderer 的 navigator.clipboard.writeText；
	 * 图片及图文富消息走原生剪贴板，因为 ClipboardItem 的平台支持并不一致。
	 */
	writeImage(dataUrl: string): Promise<void>;
	/** Atomically writes plain text, rich HTML, and the first native image. */
	writeUserMessage(request: UserMessageClipboardWriteRequest): Promise<void>;
	/** Persists a Vetta-authored rich message directly from the native clipboard. */
	pasteUserMessage(sessionId: string): Promise<UserMessageClipboardPasteResult | null>;
}

export interface DesktopWindowApi {
	minimize(): Promise<void>;
	maximize(): Promise<void>;
	close(): Promise<void>;
	isMaximized(): Promise<boolean>;
	onMaximizedChanged(handler: (isMaximized: boolean) => void): () => void;
	/** 切换窗口置顶，返回切换后的状态。 */
	toggleAlwaysOnTop(): Promise<boolean>;
	isAlwaysOnTop(): Promise<boolean>;
	/**
	 * 截取本窗口指定区域（DIP 坐标，如 getBoundingClientRect 所得）为 PNG，
	 * 经保存对话框落盘。返回保存路径，用户取消返回 null。
	 */
	captureRegion(
		rect: { x: number; y: number; width: number; height: number },
		defaultFileName: string,
	): Promise<string | null>;
}

export interface DesktopSettingsApi {
	getModelTransport(): Promise<Transport>;
	setModelTransport(transport: Transport): Promise<Transport>;
}

export interface DesktopTrayApi {
	setQuitBehavior(hideToTray: boolean): Promise<void>;
	getQuitBehavior(): Promise<boolean>;
	setTooltip(text: string): Promise<void>;
}

// ─── Permissions (macOS) ───
export type PermissionKind = "full-disk-access" | "accessibility" | "notifications" | "screen-recording";
export type PermissionStatus = "granted" | "denied" | "unknown";
export interface PermissionsSnapshot {
	fullDiskAccess: PermissionStatus;
	accessibility: PermissionStatus;
	notifications: PermissionStatus;
	screenRecording: PermissionStatus;
}
export interface DesktopPermissionsApi {
	checkAll(): Promise<PermissionsSnapshot>;
	openPane(kind: PermissionKind): Promise<void>;
}

/** 托管运行时(环境管理面板)。见 ADR-0011。 */
export interface DesktopRuntimesApi {
	getStatus(): Promise<RuntimesStatus>;
	/** 强制重新获取(内置 vendor 拷贝,失败回退下载)推荐版本。 */
	reinstall(type: RuntimeType): Promise<RuntimeStatus>;
	/** 重新探测系统已装运行时。 */
	redetect(): Promise<RuntimesStatus>;
	/** macOS 调起系统安装窗口后立即返回；Windows 下载托管 MinGit 后返回。 */
	installGit(): Promise<GitToolStatus>;
	/** 这台机器上可用的命令 shell 候选，按推荐顺序排列。**不含版本号**，很快返回。 */
	listShellCandidates(): Promise<ShellCandidate[]>;
	/**
	 * 给已知路径补上版本号与区分名。
	 *
	 * 单独一个调用是为了让设置页先用 `listShellCandidates` 把候选渲染出来，再异步补版本：
	 * 探测版本要起 pwsh，约 360ms，串进第一次调用会让整页等一秒多。
	 */
	probeShellVersions(paths: readonly string[]): Promise<ShellCandidate[]>;
	/** 当前生效的 `shellPath`；未设置时为 null（即自动选择）。 */
	getShellPath(): Promise<string | null>;
	/** 写入 `shellPath`；传 null 表示回到自动选择。 */
	setShellPath(path: string | null): Promise<void>;
}

/** 一个可选的命令 shell。`kind` 决定调用参数，见 `resolveNodeShell`。 */
export interface ShellCandidate {
	path: string;
	kind: "powershell" | "posix" | "cmd" | "wsl-launcher" | "unknown";
	name: string;
	/** 同种壳的区分名，例如 `PowerShell 7` 与 `Windows PowerShell 5.1`；界面优先显示它。 */
	qualifier?: string;
	version?: string;
}
