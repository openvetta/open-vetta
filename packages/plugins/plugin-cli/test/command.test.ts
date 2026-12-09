import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
	parsePluginAddCommand,
	parsePluginReloadCommand,
	runPluginAddCommand,
	runPluginCommand,
	type PluginCommandDependencies,
} from "../src/command.js";

describe("plugin add command", () => {
	it("parses npm add arguments", () => {
		expect(parsePluginAddCommand(["add", "@example/demo@^1", "--json"])).toEqual({
			type: "add",
			source: "@example/demo@^1",
			json: true,
		});
	});

	it("binds npm envelope identity to the Desktop install request", async () => {
		const cleanup = vi.fn().mockResolvedValue(undefined);
		const runAction = vi.fn().mockResolvedValue({
			operation: "install-from-path",
			plugin: { id: "demo", version: "1.2.0", activeVersion: "1.2.0" },
		});
		const output: string[] = [];
		const code = await runPluginAddCommand(
			{ type: "add", source: "@example/demo@1.2.0", json: false },
			{
				resolveNpmArchive: vi.fn().mockResolvedValue({
					archivePath: "C:/tmp/vetta-plugin.vettapkg",
					cleanup,
					expectedSha256: "a".repeat(64),
					integrity: "sha512-test",
					requestedSpec: "@example/demo@1.2.0",
					packageManifest: {
						name: "@example/demo",
						version: "1.2.0",
						vetta: {
							schemaVersion: 1,
							type: "desktop-plugin",
							pluginId: "demo",
							archive: "release/vetta-plugin.vettapkg",
						},
					},
				}),
				runAction,
				writeStdout: (value) => output.push(value),
				writeStderr: vi.fn(),
			},
		);

		expect(code).toBe(0);
		expect(runAction).toHaveBeenCalledWith("plugins.manage", {
			operation: "install-from-path",
			initiator: "plugin-cli",
			path: "C:/tmp/vetta-plugin.vettapkg",
			enable: true,
			source: "npm",
			expectedSha256: "a".repeat(64),
			expectedId: "demo",
			expectedVersion: "1.2.0",
			npm: {
				packageName: "@example/demo",
				requestedSpec: "@example/demo@1.2.0",
				resolvedVersion: "1.2.0",
				integrity: "sha512-test",
			},
		});
		expect(output).toEqual(["Installed demo@1.2.0.\n"]);
		expect(cleanup).toHaveBeenCalledOnce();
	});
});

describe("plugin reload command", () => {
	it("parses reload arguments", () => {
		expect(parsePluginReloadCommand(["reload", "demo", "--json"])).toEqual({
			type: "reload",
			pluginId: "demo",
			json: true,
		});
	});

	it("applies a pending plugin version through the Desktop action", async () => {
		const runAction = vi.fn().mockResolvedValue({
			operation: "reload",
			plugin: { id: "demo", version: "1.3.0", activeVersion: "1.3.0" },
		});
		const output: string[] = [];
		const code = await runPluginCommand(
			{ type: "reload", pluginId: "demo", json: false },
			{
				resolveNpmArchive: vi.fn(),
				runAction,
				writeStdout: (value) => output.push(value),
				writeStderr: vi.fn(),
			},
		);

		expect(code).toBe(0);
		expect(runAction).toHaveBeenCalledWith("plugins.manage", { operation: "reload", id: "demo" });
		expect(output).toEqual(["Reloaded demo@1.3.0.\n"]);
	});
});

describe("docs command reports the running Vetta's Plugin API", () => {
	const created: string[] = [];
	afterEach(() => {
		while (created.length) rmSync(created.pop()!, { recursive: true, force: true });
	});

	/** 一个装了 SDK 手册、声明了 pluginApiVersion 的插件工程。 */
	function pluginProject(pluginApiVersion: string): string {
		const root = mkdtempSync(join(tmpdir(), "vetta-plugin-cli-host-"));
		created.push(root);
		mkdirSync(join(root, ".git"), { recursive: true });
		const sdk = join(root, "node_modules", "@vetta-org", "plugin-sdk");
		mkdirSync(join(sdk, "docs"), { recursive: true });
		writeFileSync(join(sdk, "docs", "README.md"), "# manual", "utf8");
		writeFileSync(join(sdk, "package.json"), JSON.stringify({ name: "@vetta-org/plugin-sdk", version: "0.3.21" }));
		writeFileSync(join(root, "plugin.json"), JSON.stringify({ id: "demo", version: "1.0.0", pluginApiVersion }));
		return root;
	}

	async function docs(root: string, json: boolean, runAction: PluginCommandDependencies["runAction"]) {
		let stdout = "";
		const code = await runPluginCommand(
			{ type: "docs", json, checkLatest: false },
			{
				cwd: () => root,
				resolveNpmArchive: () => Promise.reject(new Error("unused")),
				runAction,
				writeStdout: (value) => {
					stdout += value;
				},
				writeStderr: () => {},
			},
		);
		return { code, stdout };
	}

	it("states the host version and that the project floor fits", async () => {
		const root = pluginProject("^2.14.0");
		// 只认 plugins.query 的 host 操作：输出里出现这个版本，就说明问对了宿主。
		const runAction = async (actionId: string, input: unknown) => {
			if (actionId === "plugins.query" && (input as { operation?: unknown }).operation === "host") {
				return { pluginApiVersion: "2.16.0" };
			}
			throw new Error(`unexpected action ${actionId}`);
		};

		const text = await docs(root, false, runAction);
		expect(text.code).toBe(0);
		expect(text.stdout).toContain(
			"Running Vetta supports Plugin API 2.16.0. APIs the manual marks above 2.16.0 are unavailable there.",
		);
		expect(text.stdout).not.toContain("newer than the running Vetta");

		const json = JSON.parse((await docs(root, true, runAction)).stdout);
		expect(json.host).toEqual({ pluginApiVersion: "2.16.0" });
		expect(json.hostCompatible).toBe(true);
	});

	it("warns when the project's pluginApiVersion floor is above the host", async () => {
		const root = pluginProject("^2.16.0");
		const runAction = vi.fn().mockResolvedValue({ pluginApiVersion: "2.14.0" });

		const text = await docs(root, false, runAction);
		expect(text.stdout).toContain("Running Vetta supports Plugin API 2.14.0.");
		expect(text.stdout).toContain(
			"This plugin requires Plugin API ^2.16.0, newer than the running Vetta (2.14.0): ask the user to update Vetta, or avoid those APIs and lower pluginApiVersion.",
		);

		const json = JSON.parse((await docs(root, true, runAction)).stdout);
		expect(json.host).toEqual({ pluginApiVersion: "2.14.0" });
		expect(json.hostCompatible).toBe(false);
	});

	it("still succeeds and says the version is unknown when the host cannot be asked", async () => {
		const root = pluginProject("^2.16.0");
		const runAction = vi.fn().mockRejectedValue(new Error("Unknown operation: host"));

		const text = await docs(root, false, runAction);
		expect(text.code).toBe(0);
		expect(text.stdout).toContain("Could not read the running Vetta's Plugin API version");
		expect(text.stdout).not.toContain("Running Vetta supports");

		const json = JSON.parse((await docs(root, true, runAction)).stdout);
		expect(json.ok).toBe(true);
		expect(json.host).toBeUndefined();
		expect(json).not.toHaveProperty("hostCompatible");
	});
});

describe("user declines the request in Vetta", () => {
	const rejected = {
		status: "rejected",
		actionId: "plugins.manage",
		actionTitle: "插件管理",
		message: "用户拒绝 action",
	};
	const run = (command: Parameters<typeof runPluginCommand>[0]) => {
		const stdout: string[] = [];
		const stderr: string[] = [];
		const done = runPluginCommand(command, {
			resolveNpmArchive: vi.fn(),
			runAction: vi.fn().mockResolvedValue(rejected),
			writeStdout: (value) => stdout.push(value),
			writeStderr: (value) => stderr.push(value),
		});
		return done.then((code) => ({ code, stdout, stderr }));
	};

	it("add fails with a non-zero exit and says the user declined, instead of claiming it installed", async () => {
		const { code, stdout, stderr } = await run({ type: "add", source: "./demo-0.1.0.vettapkg", json: false });
		expect(code).not.toBe(0);
		expect(stdout).toEqual([]);
		expect(stderr.join("")).toMatch(/^Rejected: the user declined/);
	});

	it("--json reports ok:false with ACTION_REJECTED", async () => {
		const { code, stdout } = await run({ type: "add", source: "./demo-0.1.0.vettapkg", json: true });
		expect(code).not.toBe(0);
		expect(JSON.parse(stdout.join(""))).toMatchObject({ ok: false, error: { code: "ACTION_REJECTED" } });
	});

	it("reload and uninstall fail the same way", async () => {
		expect((await run({ type: "reload", pluginId: "demo", json: false })).code).not.toBe(0);
		const uninstall = await run({ type: "uninstall", pluginId: "demo", json: false });
		expect(uninstall.code).not.toBe(0);
		expect(uninstall.stdout).toEqual([]);
	});
});
