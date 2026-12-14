import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("@vetta/action-rpc", () => ({ getVettaHomePath: () => currentHome() }));

let home = "";
function currentHome(): string {
	return home;
}

function freshHome(): string {
	home = mkdtempSync(join(tmpdir(), "vetta askpass "));
	return home;
}

afterEach(() => {
	vi.resetModules();
});

/**
 * askpass 入口的分平台拼装。
 *
 * 这条链路错了的表现是「密码登录一直挂到超时」，排查成本很高。历史上 Windows 分支完全
 * 没有被验证过（往返合同测试整个 skip 掉），而它其实根本跑不起来：入口是 `.sh`，
 * Windows 的 `ssh.exe` 用 CreateProcess 启动它必然失败。
 */
describe("askpass 入口", () => {
	it("POSIX 用 sh 脚本，exec 掉自己换成 Electron，进程号不变", async () => {
		const root = freshHome();
		const { ensureAskpassAssets } = await import("./askpass-assets.js");
		const assets = ensureAskpassAssets("/opt/vetta/Vetta", "linux");
		expect(assets.scriptPath).toBe(join(root, "ssh", "askpass.sh"));
		expect(assets.launcherEnv).toEqual({});
		const script = readFileSync(assets.scriptPath, "utf8");
		expect(script.startsWith("#!/bin/sh")).toBe(true);
		// exec 而不是直接调用：否则 askpass 拿到的 ppid 是中间那层 shell，轮次判定失效。
		expect(script).toContain("ELECTRON_RUN_AS_NODE=1 exec");
		expect(script).toContain('"$@"');
	});

	it("Windows 的入口是转发器 .exe：ssh 用 CreateProcess 直接启动它，中间没有 shell", async () => {
		const root = freshHome();
		const { ensureAskpassAssets } = await import("./askpass-assets.js");
		const forwarder = "C:\\Program Files\\Vetta\\resources\\build\\askpass\\vetta-askpass.exe";
		const assets = ensureAskpassAssets("C:\\Program Files\\Vetta\\Vetta.exe", "win32", forwarder);
		// .sh 不是可执行格式，.cmd 需要 shell 解释——两者都过不了 CreateProcess。
		expect(assets.scriptPath).toBe(forwarder);
		expect(assets.launcherEnv.VETTA_ASKPASS_ENTRY).toBe(join(root, "ssh", "askpass-entry.cjs"));
		expect(assets.launcherEnv.VETTA_ASKPASS_LAUNCHER).toBe("C:\\Program Files\\Vetta\\Vetta.exe");
		expect(readFileSync(assets.launcherEnv.VETTA_ASKPASS_ENTRY ?? "", "utf8")).toContain("process.stdout.write");
	});

	it("逻辑文件在两侧共用：答案走 stdout，没有通道就非零退出", async () => {
		freshHome();
		const { ensureAskpassAssets } = await import("./askpass-assets.js");
		const windows = ensureAskpassAssets("C:\\Vetta\\Vetta.exe", "win32", "C:\\Vetta\\vetta-askpass.exe");
		const source = readFileSync(windows.launcherEnv.VETTA_ASKPASS_ENTRY ?? "", "utf8");
		// OpenSSH 读的就是 stdout 第一行。
		expect(source).toContain("process.stdout.write(answer");
		// 静默放行会让确认类提示变成「默认同意」，中间人可以静默通过。
		expect(source).toContain("process.exit(1)");
		// 轮次优先取宿主写进来的值：Windows 上 ppid 指向转发器而不是 ssh。
		expect(source).toContain("VETTA_ASKPASS_ROUND");
	});

	it("每次启动都覆盖入口，保证内容与当前版本一致", async () => {
		freshHome();
		const { ensureAskpassAssets } = await import("./askpass-assets.js");
		const first = ensureAskpassAssets("/opt/Vetta", "linux");
		writeFileSync(first.scriptPath, "tampered");
		ensureAskpassAssets("/opt/Vetta", "linux");
		expect(readFileSync(first.scriptPath, "utf8")).toContain("ELECTRON_RUN_AS_NODE");
	});
});
