import { spawn, spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { resolveNodeShell } from "../../src/coding/index.js";

/**
 * Git Bash 作为命令 shell 的真机验证。
 *
 * 纯单测只能证明「拼出了 `-lc`」，证明不了它真的能跑命令、能拿到 profile 里的 PATH。
 * 这台机器上没有 Git Bash 时整体跳过，不让它在别的环境里变成噪声。
 */
function findGitBash(): string | undefined {
	if (process.platform !== "win32") return undefined;
	const result = spawnSync("where.exe", ["git.exe"], { encoding: "utf8", timeout: 10_000 });
	if (result.status !== 0 || !result.stdout) return undefined;
	// Git for Windows 把 git.exe 放在 <root>\cmd，bash.exe 在 <root>\bin。
	for (const gitPath of result.stdout.split(/\r?\n/).filter(Boolean)) {
		const candidate = resolve(dirname(gitPath.trim()), "..", "bin", "bash.exe");
		if (existsSync(candidate)) return candidate;
	}
	return undefined;
}

const gitBash = findGitBash();

describe.skipIf(!gitBash)("Git Bash 作为命令 shell（真机）", () => {
	it("解析成登录 shell 调用，而不是 `-c`", () => {
		const shell = resolveNodeShell({ customShellPath: gitBash, fileExists: () => true });

		expect(shell.executable).toBe(gitBash);
		expect(shell.args).toEqual(["-lc"]);
	});

	it("真的能跑 POSIX 命令：cwd、&&、中文输出与退出码都对", async () => {
		const shell = resolveNodeShell({ customShellPath: gitBash, fileExists: () => true });
		const result = await run(shell.executable, [...shell.args, "pwd && echo 中文 && exit 4"], process.cwd());

		expect(result.code).toBe(4);
		const [workingDirectory, greeting] = result.stdout.trim().split(/\r?\n/);
		// MSYS 把 Windows 路径呈现成 /c/...，所以只断言「是 POSIX 绝对路径且指向本项目」。
		expect(workingDirectory).toMatch(/^\/[a-z]\//);
		expect(workingDirectory?.endsWith("/open-vetta")).toBe(true);
		expect(greeting).toBe("中文");
		// 每次 `bash -lc` 都要重新读一遍 profile；并行跑测试时机器忙，默认 5s 会偶发超时。
	}, 30_000);

	it("`-lc` 带来的 profile PATH 真的生效：git 从 sh 里找得到", async () => {
		const shell = resolveNodeShell({ customShellPath: gitBash, fileExists: () => true });
		const result = await run(shell.executable, [...shell.args, "command -v git"], process.cwd());

		expect(result.code).toBe(0);
		expect(result.stdout.trim().length).toBeGreaterThan(0);
	});
});

function run(
	file: string,
	args: string[],
	cwd: string,
): Promise<{ code: number | null; stdout: string; stderr: string }> {
	return new Promise((resolveRun, rejectRun) => {
		const child = spawn(file, args, { cwd, windowsHide: true });
		let stdout = "";
		let stderr = "";
		child.stdout.on("data", (chunk: Buffer) => {
			stdout += chunk.toString("utf8");
		});
		child.stderr.on("data", (chunk: Buffer) => {
			stderr += chunk.toString("utf8");
		});
		child.on("error", rejectRun);
		child.on("close", (code) => resolveRun({ code, stdout, stderr }));
	});
}
