import { homedir } from "node:os";
import { describe, expect, it } from "vitest";
import { createWslPtyBackendFactory, resolveWslTerminalInvocation } from "./wsl-pty-backend.js";

describe("WSL 终端启动参数", () => {
	it("用 --cd 指定发行版内目录，pty 自己留在本机家目录", () => {
		const invocation = resolveWslTerminalInvocation({ distro: "Ubuntu", remotePath: "/home/me/proj" });

		expect(invocation.file).toBe("wsl.exe");
		expect(invocation.args).toEqual(["-d", "Ubuntu", "--cd", "/home/me/proj"]);
		// pty 是 Windows 进程，cwd 不能是 POSIX 路径。
		expect(invocation.cwd).toBe(homedir());
	});

	it("不带命令：终端要的是一个交互登录 shell，跑完就退的壳没有意义", () => {
		const invocation = resolveWslTerminalInvocation({ distro: "Ubuntu", remotePath: "/srv/app" });

		expect(invocation.args.some((arg) => arg === "-c" || arg === "--exec")).toBe(false);
	});

	it("允许换 wsl 二进制与宿主 cwd（便于测试与自定义安装位置）", () => {
		const invocation = resolveWslTerminalInvocation({
			distro: "kali-linux",
			remotePath: "/root",
			wslBinary: "D:\\tools\\wsl.exe",
			homeDirectory: "C:\\tmp",
		});

		expect(invocation).toEqual({
			file: "D:\\tools\\wsl.exe",
			args: ["-d", "kali-linux", "--cd", "/root"],
			cwd: "C:\\tmp",
		});
	});
});

describe("WSL 终端后端分发", () => {
	it("项目不是远端 URI 时明确报错，不去猜发行版", async () => {
		const factory = createWslPtyBackendFactory({ resolveDistro: () => "Ubuntu" });

		await expect(factory.open({ cwd: "C:\\repo", cols: 80, rows: 24 })).rejects.toThrow(/requires a remote project/);
	});

	it("主机不是 WSL 时明确报错，不退化成别的终端", async () => {
		const factory = createWslPtyBackendFactory({ resolveDistro: () => undefined });

		await expect(factory.open({ cwd: "ssh://build-01/srv/app", cols: 80, rows: 24 })).rejects.toThrow(
			/is not a WSL distribution/,
		);
	});
});
