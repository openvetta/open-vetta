import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { VETTA_HOME_ENV } from "@vetta/action-rpc";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

// 语言偏好走真实的 desktop-config-store，落在临时 VETTA_HOME 里；设备存储与密钥库用内存实现，
// 局域网服务器、中继、镜像等进程外边界都用测试接缝替换，再加上 Electron 这一个进程外边界。
vi.mock("electron", () => ({ app: { getSystemLocale: () => "en-US", getLocale: () => "en-US" } }));

const HAN = /[\u4e00-\u9fff]/;
const roots: string[] = [];
const previousHome = process.env[VETTA_HOME_ENV];

type Modules = {
	manager: typeof import("./desktop-remote-access-manager.js");
	store: typeof import("./remote-device-store.js");
};

async function load(language: "en" | "zh"): Promise<Modules> {
	const home = mkdtempSync(join(tmpdir(), "vetta-remote-i18n-"));
	roots.push(home);
	writeFileSync(join(home, "desktop-config.json"), JSON.stringify({ language }), "utf8");
	process.env[VETTA_HOME_ENV] = home;
	vi.resetModules();
	const { initAppLanguage } = await import("../i18n/index.js");
	initAppLanguage();
	return {
		manager: await import("./desktop-remote-access-manager.js"),
		store: await import("./remote-device-store.js"),
	};
}

async function buildManager(mods: Modules, lanStart: () => Promise<number>) {
	let config = { projects: [], archivedProjects: [], remoteControl: undefined } as never as Record<string, unknown>;
	const vault = new Map<string, string>();
	const store = new mods.store.RemoteDeviceStore({
		readConfig: async () => structuredClone(config) as never,
		updateConfig: async (update) => {
			config = structuredClone(await update(structuredClone(config) as never)) as never;
			return structuredClone(config) as never;
		},
		vault: {
			isAvailable: () => true,
			get: (ref) => vault.get(`${ref.namespace}/${ref.ownerId}/${ref.name}`),
			put: (ref, value) => void vault.set(`${ref.namespace}/${ref.ownerId}/${ref.name}`, value),
			remove: (ref) => void vault.delete(`${ref.namespace}/${ref.ownerId}/${ref.name}`),
		},
		defaultRelayBaseUrl: "wss://relay.example",
	});
	return new mods.manager.DesktopRemoteAccessManager({
		store,
		deviceId: "desktop-1",
		deviceName: "MacBook",
		runningSessionCount: () => 0,
		listLanEndpoints: (port) => [`192.168.1.20:${port}`],
		notifications: {
			deviceConnected: () => {},
			pairingRequested: () => {},
			screenPermissionMissing: () => {},
		},
		createMirror: () => ({ start: async () => {}, stop: () => {}, handleRequest: async () => ({}) }) as never,
		createLanServer: () => ({ start: lanStart, stop: async () => {}, listeningPort: undefined }) as never,
		createRelayLink: () => ({ start: () => {}, stop: async () => {}, reconnectNow: () => {} }),
		inviteMailbox: { publish: async () => {}, withdraw: async () => {} },
		inviteTtlMs: 60_000,
		hubGraceMs: 5,
		watchNetwork: () => () => {},
	});
}

// 首次 import 要转译整个主进程模块图，每个用例又要 resetModules 重新读取随 VETTA_HOME 变化的路径，
// 所以先热身一次。manager 在加载时会初始化日志，因此热身之前必须先把 VETTA_HOME 指到临时目录，
// 否则这些副作用会落在用户真实的应用目录里。
beforeAll(async () => {
	const warmupHome = mkdtempSync(join(tmpdir(), "vetta-remote-i18n-warmup-"));
	roots.push(warmupHome);
	process.env[VETTA_HOME_ENV] = warmupHome;
	await import("../i18n/index.js");
	await import("./desktop-remote-access-manager.js");
	await import("./remote-device-store.js");
}, 60_000);

afterAll(() => {
	if (previousHome === undefined) delete process.env[VETTA_HOME_ENV];
	else process.env[VETTA_HOME_ENV] = previousHome;
	for (const root of roots) rmSync(root, { recursive: true, force: true });
});

describe("remote access errors follow the app language", () => {
	it("reports a LAN port that cannot be bound, in English", async () => {
		const mods = await load("en");
		const manager = await buildManager(mods, async () => Promise.reject(new Error("EADDRINUSE 43117")));

		const state = await manager.createInvite();

		expect(state.error).toBe("Could not listen on the LAN port: EADDRINUSE 43117");
		expect(HAN.test(state.error ?? "")).toBe(false);
	});

	it("keeps the Chinese text for the same failure when the saved language is Chinese", async () => {
		const mods = await load("zh");
		const manager = await buildManager(mods, async () => Promise.reject(new Error("EADDRINUSE 43117")));

		const state = await manager.createInvite();

		expect(state.error).toBe("局域网端口无法监听：EADDRINUSE 43117");
	});

	it("clears the error once the port can be bound again", async () => {
		const mods = await load("en");
		let attempts = 0;
		const manager = await buildManager(mods, async () =>
			++attempts === 1 ? Promise.reject(new Error("EADDRINUSE")) : 43117,
		);

		const first = await manager.createInvite();
		expect(first.error).toMatch(/^Could not listen on the LAN port: /);
		const second = await manager.createInvite();

		expect(second.error).toBeUndefined();
	});
});
