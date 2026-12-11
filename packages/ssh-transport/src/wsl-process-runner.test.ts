import { describe, expect, it } from "vitest";
import { createNodeCommandProcessRunner } from "./node-process-runner.js";
import type { SshProcessInvocation } from "./process-runner.js";
import { createWslProcessRunner, isWslClientDiagnostic } from "./wsl-process-runner.js";

/**
 * 把「wsl.exe」换成 node：runner 的职责只有 spawn 一个二进制、透传管道、按行过滤 stderr，
 * 与那个二进制到底是什么无关，所以可以完全在 CI 上验证而不需要真的装 WSL。
 */
function nodeAsWsl() {
	return createWslProcessRunner({ wslBinary: process.execPath });
}

function runNodeScript(script: string, invocation: Partial<SshProcessInvocation> = {}) {
	return nodeAsWsl().run({ argv: ["-e", script], ...invocation });
}

describe("WSL 客户端诊断", () => {
	it.each([
		"wsl: 检测到 localhost 代理配置，但未镜像到 WSL。",
		"wsl: Detected localhost proxy config, but mirroring to WSL is not supported.",
		"wsl.exe: something went wrong",
		"  wsl: 前缀前有空白也算",
	])("%s 被认作传输诊断", (line) => {
		expect(isWslClientDiagnostic(line)).toBe(true);
	});

	it.each(["/bin/sh: wsl: not found", "hello wsl world", "wslx: nope", ""])("%s 不算", (line) => {
		expect(isWslClientDiagnostic(line)).toBe(false);
	});
});

describe("WSL 进程执行器", () => {
	it("强制设置 WSL_UTF8，否则 wsl.exe 自己的输出是 UTF-16LE", async () => {
		const result = await runNodeScript("process.stdout.write(process.env.WSL_UTF8 ?? 'missing')");

		expect(result.exitCode).toBe(0);
		expect(Buffer.from(result.stdout).toString("utf8")).toBe("1");
	});

	it("丢弃客户端诊断，保留命令自己的 stderr", async () => {
		const result = await runNodeScript(
			"process.stderr.write('wsl: 检测到 localhost 代理配置\\n'); process.stderr.write('real error\\n'); process.stderr.write('wsl: 第二条诊断\\n')",
		);

		expect(result.stderr).toBe("real error\n");
	});

	it("一行被切成两个 chunk 时仍按整行判断", async () => {
		const result = await runNodeScript(
			"process.stderr.write('wsl: 被切开'); setTimeout(() => process.stderr.write('的诊断\\nreal\\n'), 30)",
		);

		expect(result.stderr).toBe("real\n");
	});

	it("没有换行结尾的最后一行也会被过滤", async () => {
		const result = await runNodeScript("process.stderr.write('wsl: 没有换行')");

		expect(result.stderr).toBe("");
	});

	it("带上退出码，并把 stdin 交给命令", async () => {
		const result = await runNodeScript(
			"let n=0;process.stdin.on('data',c=>n+=c.length);process.stdin.on('end',()=>{process.stdout.write(String(n));process.exit(7)})",
			{
				stdin: new TextEncoder().encode("hello"),
			},
		);

		expect(result.exitCode).toBe(7);
		expect(Buffer.from(result.stdout).toString("utf8")).toBe("5");
	});

	it("不加过滤器时 stderr 原样透传：ssh 那条路不能被这次重构改变", async () => {
		const runner = createNodeCommandProcessRunner({ binary: process.execPath });
		const result = await runner.run({
			argv: ["-e", "process.stderr.write('wsl: 一模一样保留\\n')"],
		});

		expect(result.stderr).toBe("wsl: 一模一样保留\n");
	});
});
