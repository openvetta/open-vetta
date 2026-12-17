import { EventEmitter } from "node:events";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { VETTA_HOME_ENV } from "@vetta/action-rpc";
import { afterAll, describe, expect, it, vi } from "vitest";

// 语言偏好走真实的 desktop-config-store，落在临时 VETTA_HOME 里，这样「按已保存的偏好选语言」也被覆盖。
// 只替换进程外边界：git 子进程、Electron，以及与 project-clone.test.ts 一致的运行时管理器
// （它会触发 Git 安装等与本测试无关的重型依赖）。
const mocks = vi.hoisted(() => ({ exitCode: 128 }));

vi.mock("node:child_process", () => ({
	spawn: () => {
		const child = new EventEmitter() as EventEmitter & { stderr: EventEmitter; kill: () => void };
		child.stderr = new EventEmitter();
		child.kill = () => {};
		// git 以非零码退出，且 stderr 什么都没写
		queueMicrotask(() => child.emit("close", mocks.exitCode));
		return child;
	},
}));
vi.mock("electron", () => ({
	app: { getSystemLocale: () => "en-US", getLocale: () => "en-US" },
	ipcMain: { handle: vi.fn(), removeHandler: vi.fn() },
}));
vi.mock("../runtimes/manager.js", () => ({ getRuntimeManager: () => ({ shouldBlockGitCommand: () => false }) }));

const roots: string[] = [];
const previousHome = process.env[VETTA_HOME_ENV];

async function cloneWithSavedLanguage(language: "en" | "zh", exitCode: number) {
	const home = mkdtempSync(join(tmpdir(), "vetta-clone-i18n-"));
	roots.push(home);
	const parent = join(home, "workspace");
	mkdirSync(parent, { recursive: true });
	writeFileSync(join(home, "desktop-config.json"), JSON.stringify({ language }), "utf8");
	process.env[VETTA_HOME_ENV] = home;
	vi.resetModules();
	const { initAppLanguage } = await import("../i18n/index.js");
	initAppLanguage();
	const { cloneProject } = await import("./project-clone.js");
	mocks.exitCode = exitCode;
	return await cloneProject({ requestId: "r1", url: "https://example.com/a/b.git", parentDir: parent });
}

afterAll(() => {
	if (previousHome === undefined) delete process.env[VETTA_HOME_ENV];
	else process.env[VETTA_HOME_ENV] = previousHome;
	for (const root of roots) rmSync(root, { recursive: true, force: true });
});

describe("git clone fallback message follows the saved app language", () => {
	it("explains a silent git failure in English", async () => {
		const result = await cloneWithSavedLanguage("en", 128);

		expect(result).toEqual({ error: { code: "clone-failed", message: "git exited with code 128" } });
	});

	it("keeps the Chinese text when the saved language is Chinese", async () => {
		const result = await cloneWithSavedLanguage("zh", 1);

		expect(result).toEqual({ error: { code: "clone-failed", message: "git 退出码 1" } });
	});
});
