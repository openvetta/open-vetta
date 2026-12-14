import assert from "node:assert/strict";
import test from "node:test";
import { resolveBuildResourceFilters } from "./build-resource-filters.mjs";

test("Windows packages include both the app icon and native drag icon", () => {
	assert.deepEqual(resolveBuildResourceFilters(new Set(["win32"])), [
		"pet/**/*",
		"app-icons/*.png",
		"icon.ico",
		"icon.png",
		"icon.icon/**/*",
		"tray/win/*.ico",
		"askpass/*.exe",
	]);
});

test("Windows keeps the Icon Composer source that the tray icons are derived from", () => {
	// 托盘 ico 与出厂 PNG 都从 build/app-icons/default.png 派生；少了母版，
	// 下次改图标就只能靠手工重做一遍托盘资源。
	assert.ok(resolveBuildResourceFilters(new Set(["win32"])).includes("icon.icon/**/*"));
});

test("Windows ships the askpass forwarder that SSH_ASKPASS points at", () => {
	// ssh.exe 用 CreateProcess 直接启动 SSH_ASKPASS，只有真 .exe 才过得去；
	// 少了它，密码登录在 Windows 上必然失败。
	assert.ok(resolveBuildResourceFilters(new Set(["win32"])).includes("askpass/*.exe"));
	// 其它平台走 shell 脚本，不需要这个转发器。
	assert.ok(!resolveBuildResourceFilters(new Set(["darwin"])).includes("askpass/*.exe"));
	assert.ok(!resolveBuildResourceFilters(new Set(["linux"])).includes("askpass/*.exe"));
});

test("platform-specific icon filters remain isolated", () => {
	assert.deepEqual(resolveBuildResourceFilters(new Set(["linux"])), ["pet/**/*", "app-icons/*.png", "icon.png"]);
	assert.deepEqual(resolveBuildResourceFilters(new Set(["darwin"])), [
		"pet/**/*",
		"app-icons/*.png",
		"icon.icns",
		"icon.png",
		"icon-dock.png",
		"tray/mac/*.png",
	]);
});
