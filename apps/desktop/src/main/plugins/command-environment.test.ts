import { afterEach, describe, expect, it, vi } from "vitest";
import { createPluginCommandEnvironment, resolvePluginSystemProxyEnv } from "./command-environment.js";

const MANAGED_KEYS = [
	"npm_config_registry",
	"npm_config_cache",
	"npm_config_prefix",
	"npm_config_userconfig",
	"NPM_CONFIG_USERCONFIG",
] as const;

// Go/CLI 工具（gh、git、curl…）只读环境变量里的代理，不读系统代理；
// 主进程的启动环境与「应用代理」都写在 process.env 上，插件命令环境必须认得这些键。
const PROXY_KEYS = [
	"HTTP_PROXY",
	"http_proxy",
	"HTTPS_PROXY",
	"https_proxy",
	"ALL_PROXY",
	"all_proxy",
	"NO_PROXY",
	"no_proxy",
] as const;

const saved = new Map<string, string | undefined>();

function setEnv(key: string, value: string | undefined): void {
	if (!saved.has(key)) saved.set(key, process.env[key]);
	if (value === undefined) delete process.env[key];
	else process.env[key] = value;
}

afterEach(() => {
	for (const [key, value] of saved) {
		if (value === undefined) delete process.env[key];
		else process.env[key] = value;
	}
	saved.clear();
});

describe("plugin command environment", () => {
	it("forwards the managed npm registry/cache so plugin installs use the configured mirror", () => {
		setEnv("npm_config_registry", "https://registry.example.test/");
		setEnv("npm_config_cache", "/managed/npm-cache");
		setEnv("npm_config_prefix", "/managed/npm-global");

		const env = createPluginCommandEnvironment();

		expect(env.npm_config_registry).toBe("https://registry.example.test/");
		expect(env.npm_config_cache).toBe("/managed/npm-cache");
		expect(env.npm_config_prefix).toBe("/managed/npm-global");
	});

	it("forwards the managed npm userconfig (Windows shim path)", () => {
		setEnv("npm_config_userconfig", "/managed/.npmrc");
		setEnv("NPM_CONFIG_USERCONFIG", "/managed/.npmrc");

		const env = createPluginCommandEnvironment();

		expect(env.npm_config_userconfig).toBe("/managed/.npmrc");
		expect(env.NPM_CONFIG_USERCONFIG).toBe("/managed/.npmrc");
	});

	it("omits managed npm keys the host never configured", () => {
		for (const key of MANAGED_KEYS) setEnv(key, undefined);

		const env = createPluginCommandEnvironment();

		for (const key of MANAGED_KEYS) expect(env).not.toHaveProperty(key);
	});

	it("forwards uppercase proxy variables so CLI plugins reach the network through the same proxy", () => {
		setEnv("HTTP_PROXY", "http://proxy.example.test:8080");
		setEnv("HTTPS_PROXY", "http://proxy.example.test:8080");
		setEnv("ALL_PROXY", "socks5://proxy.example.test:1080");
		setEnv("NO_PROXY", "localhost,127.0.0.1,::1");

		const env = createPluginCommandEnvironment();

		expect(env.HTTP_PROXY).toBe("http://proxy.example.test:8080");
		expect(env.HTTPS_PROXY).toBe("http://proxy.example.test:8080");
		expect(env.ALL_PROXY).toBe("socks5://proxy.example.test:1080");
		expect(env.NO_PROXY).toBe("localhost,127.0.0.1,::1");
	});

	it("forwards lowercase proxy variables", () => {
		setEnv("http_proxy", "http://lower.example.test:8080");
		setEnv("https_proxy", "http://lower.example.test:8080");
		setEnv("all_proxy", "socks5://lower.example.test:1080");
		setEnv("no_proxy", "localhost,127.0.0.1");

		const env = createPluginCommandEnvironment();

		expect(env.http_proxy).toBe("http://lower.example.test:8080");
		expect(env.https_proxy).toBe("http://lower.example.test:8080");
		expect(env.all_proxy).toBe("socks5://lower.example.test:1080");
		expect(env.no_proxy).toBe("localhost,127.0.0.1");
	});

	it("omits proxy keys the host never configured", () => {
		for (const key of PROXY_KEYS) setEnv(key, undefined);

		const env = createPluginCommandEnvironment();

		for (const key of PROXY_KEYS) expect(env).not.toHaveProperty(key);
	});

	it("lets caller proxy overrides win over inherited proxy values", () => {
		setEnv("HTTPS_PROXY", "http://inherited.example.test:8080");

		const env = createPluginCommandEnvironment({ HTTPS_PROXY: "http://caller.example.test:8080" });

		expect(env.HTTPS_PROXY).toBe("http://caller.example.test:8080");
	});

	it.each([
		["HTTPS_PROXY", "https_proxy"],
		["https_proxy", "HTTPS_PROXY"],
	])("caller setting %s also drops the inherited %s, so tools cannot pick the host proxy instead", (set, other) => {
		// curl 与 git 优先认小写，Go 优先认大写，Windows 去重后只留大写：留下另一种写法，
		// 插件指定的代理就会被宿主的盖掉。
		setEnv("HTTPS_PROXY", "http://inherited.example.test:8080");
		setEnv("https_proxy", "http://inherited.example.test:8080");
		setEnv("NO_PROXY", "localhost");

		const env = createPluginCommandEnvironment({ [set]: "http://caller.example.test:8080" });

		expect(env[set]).toBe("http://caller.example.test:8080");
		expect(env).not.toHaveProperty(other);
		expect(env.NO_PROXY).toBe("localhost");
	});

	it("keeps caller overrides above inherited values and still drops unrelated host env", () => {
		setEnv("npm_config_registry", "https://registry.example.test/");
		setEnv("VETTA_SECRET_TOKEN", "must-not-leak");

		const env = createPluginCommandEnvironment({ npm_config_registry: "https://caller.example.test/" });

		expect(env.npm_config_registry).toBe("https://caller.example.test/");
		expect(env).not.toHaveProperty("VETTA_SECRET_TOKEN");
	});
});

describe("plugin command system proxy", () => {
	function clearProxyEnv(): void {
		for (const key of PROXY_KEYS) setEnv(key, undefined);
	}

	it("hands the system proxy to commands when the host has no proxy variables", async () => {
		clearProxyEnv();

		const env = createPluginCommandEnvironment(
			undefined,
			await resolvePluginSystemProxyEnv(async () => "PROXY 127.0.0.1:7890"),
		);

		// curl 对 http:// 只认小写，gh 与 git 大小写都认，所以两种写法都要有。
		for (const key of ["HTTP_PROXY", "http_proxy", "HTTPS_PROXY", "https_proxy"]) {
			expect(env[key]).toBe("http://127.0.0.1:7890");
		}
		// 局域网与本机服务不该被送进代理。
		expect(env.NO_PROXY).toContain("127.0.0.1");
		expect(env.no_proxy).toContain("192.168.0.0/16");
	});

	it("prefers proxy variables the host already has over the system proxy", async () => {
		clearProxyEnv();
		setEnv("HTTPS_PROXY", "http://shell.example.test:8080");

		const env = createPluginCommandEnvironment(
			undefined,
			await resolvePluginSystemProxyEnv(async () => "PROXY 127.0.0.1:7890"),
		);

		expect(env.HTTPS_PROXY).toBe("http://shell.example.test:8080");
		expect(env).not.toHaveProperty("HTTP_PROXY");
	});

	it("keeps the bypass list the user exported when only the system has a proxy", async () => {
		clearProxyEnv();
		setEnv("NO_PROXY", "git.corp.example.test");

		const env = createPluginCommandEnvironment(
			undefined,
			await resolvePluginSystemProxyEnv(async () => "PROXY 127.0.0.1:7890"),
		);

		expect(env.HTTPS_PROXY).toBe("http://127.0.0.1:7890");
		expect(env.NO_PROXY).toBe("git.corp.example.test");
		if (process.platform !== "win32") expect(env).not.toHaveProperty("no_proxy");
	});

	it.each([
		["its own proxy", "http://caller.example.test:8080"],
		["an empty value to go direct", ""],
	])("stays out of the way when the caller passes %s", async (_label, value) => {
		clearProxyEnv();

		const env = createPluginCommandEnvironment(
			{ HTTPS_PROXY: value },
			await resolvePluginSystemProxyEnv(async () => "PROXY 127.0.0.1:7890"),
		);

		expect(env.HTTPS_PROXY).toBe(value);
		for (const key of ["https_proxy", "HTTP_PROXY", "http_proxy"]) expect(env).not.toHaveProperty(key);
	});

	it("goes direct when the system has no proxy", async () => {
		clearProxyEnv();

		expect(await resolvePluginSystemProxyEnv(async () => "DIRECT")).toEqual({});
	});

	it("does not hold commands back when the system proxy lookup never answers", async () => {
		clearProxyEnv();
		vi.useFakeTimers();
		try {
			const pending = resolvePluginSystemProxyEnv(() => new Promise<string>(() => {}));
			await vi.runAllTimersAsync();

			expect(await pending).toEqual({});
		} finally {
			vi.useRealTimers();
		}
	});
});
