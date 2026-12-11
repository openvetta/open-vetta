import { describe, expect, it } from "vitest";
import { findGitBash } from "./bash-locator.js";

function exists(...paths: string[]): (path: string) => boolean {
	const set = new Set(paths);
	return (path) => set.has(path);
}

function onPath(...entries: readonly string[]): (command: string) => readonly string[] {
	return (command) => entries.filter((entry) => entry.toLowerCase().endsWith(command.toLowerCase()));
}

const GIT_ROOT = "C:\\softwares\\git\\Git";
const GIT_BASH = `${GIT_ROOT}\\bin\\bash.exe`;

describe("findGitBash", () => {
	it("从 where git.exe 反推安装根：Git 装在非默认目录时也能找到", () => {
		// 本机的真实情况：Git 装在 C:\softwares\git\Git，只有 <root>\cmd 进了 PATH，
		// 所以 `where bash` 只会命中 WSL 启动器。不反推就永远找不到 Git Bash。
		const found = findGitBash({
			platform: "win32",
			env: {},
			fileExists: exists(GIT_BASH),
			findExecutables: onPath(`${GIT_ROOT}\\cmd\\git.exe`),
		});

		expect(found).toBe(GIT_BASH);
	});

	it("VETTA_BASH / GIT_BASH 优先于一切自动探测", () => {
		const custom = "D:\\tools\\bash.exe";
		expect(
			findGitBash({
				platform: "win32",
				env: { VETTA_BASH: custom },
				fileExists: exists(custom, GIT_BASH),
				findExecutables: onPath(`${GIT_ROOT}\\cmd\\git.exe`),
			}),
		).toBe(custom);
		expect(
			findGitBash({
				platform: "win32",
				env: { GIT_BASH: custom },
				fileExists: exists(custom),
				findExecutables: () => [],
			}),
		).toBe(custom);
	});

	it("跳过 WSL 启动器：System32 与应用别名目录下的 bash.exe 都不是 Git Bash", () => {
		const found = findGitBash({
			platform: "win32",
			env: {},
			fileExists: exists(
				"C:\\Windows\\System32\\bash.exe",
				"C:\\Users\\me\\AppData\\Local\\Microsoft\\WindowsApps\\bash.exe",
			),
			findExecutables: onPath(
				"C:\\Windows\\System32\\bash.exe",
				"C:\\Users\\me\\AppData\\Local\\Microsoft\\WindowsApps\\bash.exe",
			),
		});

		expect(found).toBeUndefined();
	});

	it("标准安装路径作为兜底", () => {
		const standard = "C:\\Program Files\\Git\\bin\\bash.exe";
		const found = findGitBash({
			platform: "win32",
			env: {},
			fileExists: exists(standard),
			findExecutables: () => [],
		});

		expect(found).toBe(standard);
	});

	it("什么都没装时返回 undefined，不编一个路径出来", () => {
		expect(
			findGitBash({ platform: "win32", env: {}, fileExists: () => false, findExecutables: () => [] }),
		).toBeUndefined();
	});

	it("非 Windows 用固定路径", () => {
		expect(
			findGitBash({ platform: "darwin", env: {}, fileExists: exists("/bin/bash"), findExecutables: () => [] }),
		).toBe("/bin/bash");
	});
});
