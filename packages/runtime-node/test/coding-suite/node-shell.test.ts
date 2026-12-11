import { delimiter } from "node:path";
import { describe, expect, it } from "vitest";
import {
	classifyNodeShell,
	createNodeShellEnvironment,
	getNodeShellCommandPrefix,
	resolveNodeShell,
	WINDOWS_POWERSHELL_UTF8_COMMAND_PREFIX,
} from "../../src/coding/index.js";

describe("Node shell runtime", () => {
	it("validates and selects a custom shell", () => {
		expect(resolveNodeShell({ customShellPath: "C:/tools/bash.exe", fileExists: () => true })).toEqual({
			executable: "C:/tools/bash.exe",
			args: ["-lc"],
		});
		expect(() =>
			resolveNodeShell({
				customShellPath: "C:/missing/bash.exe",
				settingsPath: "C:/vetta/settings.json",
				fileExists: () => false,
			}),
		).toThrow("Please update shellPath in C:/vetta/settings.json");
	});

	it("uses the stable Windows shell preference and fallback", () => {
		const found = new Map([["powershell.exe", "C:/Windows/powershell.exe"]]);
		expect(
			resolveNodeShell({
				platform: "win32",
				fileExists: () => false,
				findExecutable: (name) => found.get(name),
			}),
		).toEqual({
			executable: "C:/Windows/powershell.exe",
			args: ["-NoLogo", "-NoProfile", "-NonInteractive", "-Command"],
		});
		expect(resolveNodeShell({ platform: "win32", fileExists: () => false, findExecutable: () => undefined })).toEqual(
			{ executable: "cmd.exe", args: ["/d", "/s", "/c"] },
		);
	});

	it("adds the PowerShell UTF-8 prefix only on Windows", () => {
		expect(getNodeShellCommandPrefix("C:/tools/pwsh.exe", "win32")).toBe(WINDOWS_POWERSHELL_UTF8_COMMAND_PREFIX);
		expect(getNodeShellCommandPrefix("/usr/bin/pwsh", "linux")).toBeUndefined();
	});

	it("prepends the managed bin directory exactly once", () => {
		const binDirectory = process.platform === "win32" ? "C:/vetta/bin" : "/vetta/bin";
		const initialPath =
			process.platform === "win32"
				? ["C:/Windows", "C:/tools"].join(delimiter)
				: ["/usr/local/bin", "/usr/bin"].join(delimiter);
		const first = createNodeShellEnvironment(binDirectory, { Path: initialPath, KEEP: "value" });
		const second = createNodeShellEnvironment(binDirectory, first);
		expect(first.Path).toBe([binDirectory, initialPath].join(delimiter));
		expect(second.Path).toBe(first.Path);
		expect(second.KEEP).toBe("value");
	});
});

describe("shell 种类", () => {
	it.each([
		["C:\\Program Files\\Git\\bin\\bash.exe", "posix"],
		["C:\\Program Files\\Git\\usr\\bin\\bash.exe", "posix"],
		["/bin/zsh", "posix"],
		["/usr/bin/dash", "posix"],
		["C:\\Program Files\\PowerShell\\7\\pwsh.exe", "powershell"],
		["C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe", "powershell"],
		["C:\\Windows\\System32\\cmd.exe", "cmd"],
		["C:\\Windows\\System32\\wsl.exe", "wsl-launcher"],
		["/usr/bin/wsl", "wsl-launcher"],
		// WSL 的 bash.exe 与 Git Bash 同名，只能靠位置区分。
		["C:\\Windows\\System32\\bash.exe", "wsl-launcher"],
		["C:\\Users\\me\\AppData\\Local\\Microsoft\\WindowsApps\\bash.exe", "wsl-launcher"],
		// fish、nushell 不接受 `-lc` 的语义，落回 unknown 的 `-c`。
		["/usr/local/bin/fish", "unknown"],
		["C:\\tools\\nu.exe", "unknown"],
	] as const)("%s → %s", (shellPath, kind) => {
		expect(classifyNodeShell(shellPath)).toBe(kind);
	});

	it("Git Bash 用登录 shell 拿 profile 里的 PATH，其他程序不猜参数", () => {
		const gitBash = "C:\\Program Files\\Git\\bin\\bash.exe";
		expect(resolveNodeShell({ customShellPath: gitBash, fileExists: () => true }).args).toEqual(["-lc"]);
		expect(resolveNodeShell({ customShellPath: "C:\\tools\\nu.exe", fileExists: () => true }).args).toEqual(["-c"]);
	});

	it("WSL 启动器被明确拒绝，而不是拼出 `wsl.exe -c` 让每条命令都失败", () => {
		for (const shellPath of [
			"C:\\Windows\\System32\\wsl.exe",
			"C:\\Windows\\System32\\bash.exe",
			"C:\\Users\\me\\AppData\\Local\\Microsoft\\WindowsApps\\bash.exe",
		]) {
			expect(() => resolveNodeShell({ customShellPath: shellPath, fileExists: () => true })).toThrow(
				/is a WSL launcher, not a shell/,
			);
		}
	});
});
