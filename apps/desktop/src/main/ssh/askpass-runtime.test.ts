import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * askpass 环境变量在「有缺件」时的行为。
 *
 * 缺件的现场是最难查的一类：Windows 上转发器没被构建出来，ssh 只回一句
 * `CreateProcessW failed error:2/193`，用户看到的却是「口令明明是对的却连不上」。
 * 这里钉住两件事——密码主机必须立刻带着可执行的原因失败，私钥主机不该被无辜拖累。
 */

const PACKAGED_EXE = "C:\\Program Files\\Vetta\\Vetta.exe";
let resources = "";
// Electron 注入的是只读属性，测试里却必须换资源目录；类型上如实标注这次改写。
const processWithResources = process as typeof process & { resourcesPath?: string };

vi.mock("electron", () => ({
	app: { isPackaged: true, getPath: () => PACKAGED_EXE },
}));
vi.mock("../logger.js", () => ({
	getAppLogger: () => ({ info: () => undefined, warn: () => undefined, error: () => undefined }),
}));
vi.mock("../credentials/desktop-credential-vault.js", () => ({
	getDesktopCredentialVault: () => ({ isAvailable: () => false, has: () => false }),
}));
vi.mock("./ssh-prompt-broker.js", () => ({
	askSshPromptInRenderer: async () => ({ ok: false }),
}));

// 真的命名管道只有 Windows 能监听；这里只关心环境变量怎么拼。
vi.mock("./askpass-server.js", () => ({
	createSshAskpassChannel: () => ({ socketPath: "test-pipe", token: "test-token", close: () => undefined }),
}));

const platform = process.platform;

function loadRuntime() {
	return import("./askpass-runtime.js");
}

/** 打包布局里的转发器位置：`extraResources` 把 `build/` 原样放到资源根下。 */
function forwarderPath(): string {
	return join(resources, "build", "askpass", "vetta-askpass.exe");
}

function writeForwarder(): void {
	mkdirSync(join(resources, "build", "askpass"), { recursive: true });
	writeFileSync(forwarderPath(), "MZ");
}

beforeEach(() => {
	resources = mkdtempSync(join(tmpdir(), "vetta askpass runtime "));
	processWithResources.resourcesPath = resources;
	// 逻辑文件写在数据根下，不隔离就会覆盖开发者自己正在用的 ~/.vetta/ssh。
	vi.stubEnv("VETTA_HOME", join(resources, "home"));
	// 转发器只属于 Windows，其他平台走生成的 shell 脚本，不会缺件。
	Object.defineProperty(process, "platform", { value: "win32" });
});

afterEach(() => {
	Object.defineProperty(process, "platform", { value: platform });
	vi.unstubAllEnvs();
	vi.resetModules();
	rmSync(resources, { recursive: true, force: true });
});

describe("askpass 环境变量", () => {
	it("打包态从资源目录里取转发器，并把它交给 SSH_ASKPASS", async () => {
		writeForwarder();
		const { resolveAskpassEnvironment } = await loadRuntime();

		const env = resolveAskpassEnvironment("h1", () => "构建机");

		// 这条路径必须与 build-resource-filters 的 `askpass/*.exe` 落点一致，
		// 否则打包出去的安装包里永远找不到它。
		expect(env?.SSH_ASKPASS).toBe(forwarderPath());
		expect(env?.SSH_ASKPASS_REQUIRE).toBe("force");
		expect(env?.VETTA_ASKPASS_HOST).toBe("h1");
	});

	it("转发器缺失时，密码主机带着原因失败而不是退化", async () => {
		const { resolveAskpassEnvironment } = await loadRuntime();

		expect(() => resolveAskpassEnvironment("h1", () => "构建机", { requiresPrompt: true })).toThrow(
			/Cannot ask 构建机 for its password: .*is missing/,
		);
	});

	it("转发器缺失时，私钥主机照旧退化——免密主机与本机缺件无关", async () => {
		const { resolveAskpassEnvironment } = await loadRuntime();

		expect(resolveAskpassEnvironment("h1", () => "构建机")).toBeUndefined();
	});
});
