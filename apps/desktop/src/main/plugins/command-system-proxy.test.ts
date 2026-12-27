import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const system = vi.hoisted(() => ({ proxy: "DIRECT" }));

vi.mock("electron", () => ({
	app: { getPath: () => tmpdir(), isPackaged: false },
	webContents: { getAllWebContents: () => [] },
	BrowserWindow: { getAllWindows: () => [] },
	session: { defaultSession: { resolveProxy: async () => system.proxy } },
}));
vi.mock("../logger.js", () => ({
	getAppLogger: () => ({ debug: () => {}, info: () => {}, warn: () => {}, error: () => {} }),
}));
vi.mock("../runtimes/manager.js", () => ({
	getRuntimeManager: () => ({ shouldBlockGitCommand: () => false }),
}));
vi.mock("./plugin-runtime-service.js", () => ({ refreshAgentPlugins: () => {} }));
vi.mock("./plugin-catalog.js", () => ({
	listPlugins: () => [
		{
			id: "demo",
			enabled: true,
			permissions: ["agent.command.run", "agent.command.spawn"],
			grantedPermissions: ["agent.command.run", "agent.command.spawn"],
			declaredCommands: ["git", process.execPath],
			grantedCommandNames: ["git", process.execPath],
			cliProviders: [
				{ id: "cli", command: process.execPath, install: { command: process.execPath, args: ["--version"] } },
			],
		},
	],
}));

const { runPluginCommand } = await import("./command-runner.js");
const { getPluginCommandSpawnStatus, spawnPluginCommand } = await import("./command-spawner.js");
const { PluginCliProviderService } = await import("./plugin-cli-provider-service.js");

const PRINT_PROXY = ["-e", "process.stdout.write('proxy=' + process.env.HTTPS_PROXY)"];

let proxy: Server;
let proxyAddress: string;
let connectedHosts: string[];

beforeEach(async () => {
	for (const name of ["HTTP_PROXY", "HTTPS_PROXY", "ALL_PROXY", "NO_PROXY"]) {
		vi.stubEnv(name, undefined);
		vi.stubEnv(name.toLowerCase(), undefined);
	}
	connectedHosts = [];
	proxy = createServer();
	proxy.on("connect", (request, socket) => {
		connectedHosts.push(request.url ?? "");
		socket.end("HTTP/1.1 502 Bad Gateway\r\n\r\n");
	});
	await new Promise<void>((resolve) => proxy.listen(0, "127.0.0.1", resolve));
	proxyAddress = `127.0.0.1:${(proxy.address() as AddressInfo).port}`;
	system.proxy = `PROXY ${proxyAddress}`;
});

afterEach(async () => {
	vi.unstubAllEnvs();
	await new Promise((resolve) => proxy.close(resolve));
});

describe("只设了系统代理时的插件命令", () => {
	it("command.run 启动的 git 经系统代理访问远端", async () => {
		const result = await runPluginCommand("demo", "git", ["ls-remote", "https://repo.example.invalid/x.git"], {});

		expect(result.exitCode).not.toBe(0);
		expect(connectedHosts).toEqual(["repo.example.invalid:443"]);
	});

	it("用户关掉系统代理后，下一条命令就不再走它", async () => {
		const before = await runPluginCommand("demo", process.execPath, PRINT_PROXY, {});
		system.proxy = "DIRECT";
		const after = await runPluginCommand("demo", process.execPath, PRINT_PROXY, {});

		expect(before.stdout).toBe(`proxy=http://${proxyAddress}`);
		expect(after.stdout).toBe("proxy=undefined");
	});

	it("command.spawn 启动的长跑命令同样带上系统代理", async () => {
		const { spawnId } = await spawnPluginCommand("demo", process.execPath, PRINT_PROXY, {});

		await vi.waitFor(() =>
			expect(getPluginCommandSpawnStatus("demo", spawnId).recentOutput).toBe(`proxy=http://${proxyAddress}`),
		);
	});

	it("CLI provider 的单次与长跑命令同样带上系统代理", async () => {
		const service = new PluginCliProviderService();
		await service.retry("demo", "cli");

		const run = await service.run("demo", "cli", PRINT_PROXY);
		const { spawnId } = await service.spawn("demo", "cli", PRINT_PROXY);

		expect(run.stdout).toBe(`proxy=http://${proxyAddress}`);
		await vi.waitFor(() =>
			expect(service.getSpawnStatus("demo", spawnId).recentOutput).toBe(`proxy=http://${proxyAddress}`),
		);
	});
});
