import { describe, expect, it } from "vitest";
import { detectShellCandidates, extractVersion } from "../../src/coding/index.js";

function exists(...paths: string[]): (path: string) => boolean {
	const set = new Set(paths.map((path) => path.toLowerCase()));
	return (path) => set.has(path.toLowerCase());
}

function found(entries: readonly [string, string][]): (command: string) => string | undefined {
	const map = new Map(entries.map(([command, path]) => [command.toLowerCase(), path]));
	return (command) => map.get(command.toLowerCase());
}

const PWSH = "C:\\softwares\\powershell\\7\\pwsh.exe";
const GIT_BASH = "C:\\softwares\\git\\Git\\bin\\bash.exe";
const GIT_EXE = "C:\\softwares\\git\\Git\\cmd\\git.exe";
const CMD = "C:\\Windows\\System32\\cmd.exe";

function runVersion(versions: Record<string, string>) {
	return (file: string, _args: readonly string[]) => ({
		status: 0,
		stdout: versions[file.toLowerCase()] ?? "unknown",
	});
}

describe("shell 候选探测", () => {
	it("按推荐顺序列出 pwsh、Git Bash、cmd，并带上版本", () => {
		const candidates = detectShellCandidates({
			platform: "win32",
			env: {},
			fileExists: exists(PWSH, GIT_BASH, CMD),
			findExecutable: found([
				["pwsh.exe", PWSH],
				["git.exe", GIT_EXE],
				["cmd.exe", CMD],
			]),
			run: runVersion({ [PWSH.toLowerCase()]: "PowerShell 7.4.0", [CMD.toLowerCase()]: "10.0.22621" }),
		});

		expect(candidates.map((candidate) => candidate.path)).toEqual([PWSH, GIT_BASH, CMD]);
		expect(candidates.map((candidate) => candidate.kind)).toEqual(["powershell", "posix", "cmd"]);
		expect(candidates[1]?.name).toBe("Git Bash");
		expect(candidates[0]?.version).toBe("7.4.0");
	});

	it("Git Bash 靠 where git 反推：Git 装在非默认目录时也能列出", () => {
		const candidates = detectShellCandidates({
			platform: "win32",
			env: {},
			fileExists: exists(GIT_BASH),
			// 只有 git.exe 在 PATH 上，bash.exe 不在——这正是本机的真实情况。
			findExecutable: found([["git.exe", GIT_EXE]]),
			run: runVersion({}),
		});

		expect(candidates.map((candidate) => candidate.path)).toEqual([GIT_BASH]);
	});

	it("同一路径不重复出现：VETTA_BASH 与反推指向同一个文件时只列一次", () => {
		const candidates = detectShellCandidates({
			platform: "win32",
			env: { VETTA_BASH: GIT_BASH },
			fileExists: exists(GIT_BASH),
			findExecutable: found([["git.exe", GIT_EXE]]),
			run: runVersion({}),
		});

		expect(candidates).toHaveLength(1);
		expect(candidates[0]?.path).toBe(GIT_BASH);
	});

	it("WSL 启动器不会混进候选", () => {
		const candidates = detectShellCandidates({
			platform: "win32",
			env: {},
			fileExists: exists("C:\\Windows\\System32\\bash.exe"),
			findExecutable: (command) => (command === "bash.exe" ? "C:\\Windows\\System32\\bash.exe" : undefined),
			run: runVersion({}),
		});

		expect(candidates).toEqual([]);
	});

	it("取不到版本不影响候选本身可用", () => {
		const candidates = detectShellCandidates({
			platform: "win32",
			env: {},
			fileExists: exists(CMD),
			findExecutable: found([["cmd.exe", CMD]]),
			run: () => ({ status: 1, stdout: "" }),
		});

		expect(candidates).toEqual([{ path: CMD, kind: "cmd", name: "cmd" }]);
	});

	it("macOS 先列 zsh 再列 bash，各叫各的名字", () => {
		const candidates = detectShellCandidates({
			platform: "darwin",
			env: {},
			fileExists: exists("/bin/bash", "/bin/zsh"),
			findExecutable: found([
				["bash", "/bin/bash"],
				["zsh", "/bin/zsh"],
			]),
			run: runVersion({
				"/bin/zsh": "zsh 5.9 (arm64-apple-darwin27.0)",
				"/bin/bash": "GNU bash, version 3.2.57(1)-release (arm64-apple-darwin27)",
			}),
		});

		expect(candidates).toEqual([
			{ path: "/bin/zsh", kind: "posix", name: "zsh", version: "5.9" },
			{ path: "/bin/bash", kind: "posix", name: "Bash", qualifier: "Bash 3", version: "3.2.57" },
		]);
	});

	it("Linux 先列 bash；路径里带 git 字样也不会被叫成 Git Bash", () => {
		const bash = "/home/me/git/tools/bash";
		const candidates = detectShellCandidates({
			platform: "linux",
			env: {},
			fileExists: exists(bash, "/usr/bin/zsh"),
			findExecutable: found([
				["bash", bash],
				["zsh", "/usr/bin/zsh"],
			]),
			run: runVersion({}),
		});

		expect(candidates.map((candidate) => candidate.name)).toEqual(["Bash", "zsh"]);
	});
});

/**
 * 一台机器同时装 pwsh 7 和 Windows PowerShell 是常态。两个候选都叫 `PowerShell` 的话，
 * 设置页下拉里就是两行一样的字，用户没法选。这里锁住「同种壳可区分」这个结果。
 */
describe("同种 shell 的区分名", () => {
	const PWSH5 = "C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe";

	it("pwsh 7 与 Windows PowerShell 5.1 各自带上主版本，不再都叫 PowerShell", () => {
		const candidates = detectShellCandidates({
			platform: "win32",
			env: {},
			fileExists: exists(PWSH, PWSH5),
			findExecutable: found([
				["pwsh.exe", PWSH],
				["powershell.exe", PWSH5],
			]),
			run: runVersion({ [PWSH.toLowerCase()]: "PowerShell 7.6.11", [PWSH5.toLowerCase()]: "5.1.26100.1882" }),
		});

		expect(candidates.map((candidate) => candidate.qualifier)).toEqual(["PowerShell 7", "Windows PowerShell 5.1"]);
		// name 保持短名：别处按名字分类，不跟着版本变。
		expect(candidates.map((candidate) => candidate.name)).toEqual(["PowerShell", "PowerShell"]);
	});

	it("Git Bash 与 cmd 不额外加版本：一台机器通常只有一份，加了反而啰嗦", () => {
		const candidates = detectShellCandidates({
			platform: "win32",
			env: {},
			fileExists: exists(GIT_BASH, CMD),
			findExecutable: found([
				["git.exe", GIT_EXE],
				["cmd.exe", CMD],
			]),
			run: runVersion({
				[GIT_BASH.toLowerCase()]: "GNU bash, version 5.2.37(1)-release (x86_64-pc-msys)",
				[CMD.toLowerCase()]: "Microsoft Windows [版本 10.0.26100.4946]",
			}),
		});

		expect(candidates.map((candidate) => candidate.qualifier)).toEqual([undefined, undefined]);
	});

	it("取不到版本时没有区分名，界面退回短名而不是显示空标签", () => {
		const candidates = detectShellCandidates({
			platform: "win32",
			env: {},
			fileExists: exists(PWSH),
			findExecutable: found([["pwsh.exe", PWSH]]),
			run: () => ({ status: 1, stdout: "" }),
		});

		expect(candidates).toEqual([{ path: PWSH, kind: "powershell", name: "PowerShell" }]);
	});
});

/**
 * 各家的 `--version` 输出长度和内容都不一样，直接透传会让设置页下拉一项比一项长。
 * 这里锁住「只留版本号」这个结果，并覆盖本地化输出（中文 Windows 的 cmd 写「版本」）。
 */
describe("版本号提取", () => {
	it("bash：去掉 release 与架构，只留版本号", () => {
		expect(
			extractVersion(
				"GNU bash, version 5.2.37(1)-release (x86_64-pc-msys)\nCopyright (C) 2022 Free Software Foundation",
			),
		).toBe("5.2.37");
	});

	it("cmd：从方括号里取，中英文都认", () => {
		expect(extractVersion("Microsoft Windows [版本 10.0.26100.4946]")).toBe("10.0.26100.4946");
		expect(extractVersion("Microsoft Windows [Version 10.0.22621.2861]")).toBe("10.0.22621.2861");
	});

	it("pwsh：首行只有名字和版本号", () => {
		expect(extractVersion("PowerShell 7.6.11")).toBe("7.6.11");
	});

	it("首行没有版本号时继续往下找", () => {
		expect(extractVersion("Windows PowerShell\nCopyright (C) Microsoft Corporation.\n\n5.1.26100.1882")).toBe(
			"5.1.26100.1882",
		);
	});

	it("完全取不到版本时返回 undefined，界面不显示版本而不是显示半句废话", () => {
		expect(extractVersion("")).toBeUndefined();
		expect(extractVersion("unknown\n")).toBeUndefined();
	});
});
