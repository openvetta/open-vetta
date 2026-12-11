import { describe, expect, it } from "vitest";
import { detectShellCandidates } from "../../src/coding/index.js";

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
		expect(candidates[0]?.version).toBe("PowerShell 7.4.0");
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

		expect(candidates).toEqual([{ path: CMD, kind: "cmd", name: "Command Prompt" }]);
	});

	it("POSIX 平台列出 bash / zsh，且路径不重复", () => {
		const candidates = detectShellCandidates({
			platform: "darwin",
			env: {},
			fileExists: exists("/bin/bash", "/bin/zsh"),
			findExecutable: (command) => (command === "bash" ? "/bin/bash" : command === "zsh" ? "/bin/zsh" : undefined),
			run: runVersion({}),
		});

		expect(candidates.map((candidate) => candidate.path)).toEqual(["/bin/bash", "/bin/zsh"]);
	});
});
