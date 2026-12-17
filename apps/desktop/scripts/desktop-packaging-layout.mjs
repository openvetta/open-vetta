import { existsSync } from "node:fs";
import { join } from "node:path";

/**
 * Desktop production staging layout.
 *
 * The pack step copies build output to these top-level directories inside the
 * Electron app archive. Runtime code in packaged mode must resolve resources
 * relative to this layout, not the development dist/ directory.
 */
export const DESKTOP_BUILD_OUTPUTS = Object.freeze([
	{ source: "dist/main", target: "main" },
	{ source: "dist/preload", target: "preload" },
	{ source: "dist/renderer", target: "renderer" },
	// 手机端插件视图宿主页面（ADR-0173）：与 renderer 并列，桌面经远程连接把它交给手机。
	{ source: "dist/plugin-view-host", target: "plugin-view-host" },
	{ source: "dist/ocr-preload", target: "ocr-preload" },
	{ source: "dist/ocr-runner", target: "ocr-runner" },
]);

/**
 * dist/main 里除 index.js 外必须存在的运行时文件。codemode 沙箱的 worker 与 wasm 由
 * src/main/agent-runtime/codemode-assets.ts 按同目录路径读取，缺任何一个都会让功能开关打开后每次调用失败。
 */
export const DESKTOP_MAIN_REQUIRED_OUTPUTS = Object.freeze(["codemode-worker.js", "quickjs.wasm"]);

export function findMissingMainOutputs(mainOutputDir) {
	return DESKTOP_MAIN_REQUIRED_OUTPUTS.filter((fileName) => !existsSync(join(mainOutputDir, fileName)));
}

export const VETTA_PLUGIN_FILE_ASSOCIATION = Object.freeze({
	ext: "vettapkg",
	name: "Vetta Plugin Package",
	description: "Installable Vetta plugin package",
	mimeType: "application/vnd.vetta.plugin+zip",
	role: "Editor",
});

export const DESKTOP_REQUIRED_SOURCE_FILES = Object.freeze([
	"src/main/main.ts",
	"src/main/codemode-worker.ts",
	"src/preload/index.ts",
	"src/preload/remote-desktop.ts",
	"src/renderer/index.html",
	"src/renderer/remote-desktop-host.html",
	"src/plugin-view-host/index.html",
]);
