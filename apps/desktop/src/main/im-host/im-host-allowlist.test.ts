import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ImConfig } from "./config-store.js";
import type { ImCredentials } from "./credential-store.js";
import type { SidecarHooks } from "./sidecar-manager.js";

const mocks = vi.hoisted(() => ({
	config: undefined as unknown,
	credentials: {} as unknown,
	hooks: {} as unknown,
	rememberConfig: vi.fn(),
}));

vi.mock("electron", () => ({
	app: { getSystemLocale: () => "en-US", getLocale: () => "en-US" },
	ipcMain: { handle: vi.fn(), removeHandler: vi.fn() },
}));
vi.mock("../config/desktop-config-store.js", () => ({ readConfigSync: () => ({ language: "en" }) }));
vi.mock("../logger.js", () => ({
	getAppLogger: () => ({ info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() }),
}));
vi.mock("../ipc/fs.js", () => ({ DEFAULT_IM_CONVERSATION_CWD: "/tmp/im" }));
vi.mock("../models/probe.js", () => ({ probeModelProvider: vi.fn(async () => ({ ok: true })) }));
vi.mock("./signal-cli-locator.js", () => ({ detectSignalCli: () => ({ path: undefined, installHint: "" }) }));
vi.mock("./coding-agent-spec.js", () => ({ buildCodingAgentSpec: () => ({ command: "node", args: [] }) }));
vi.mock("./binary-resolver.js", () => ({ resolveImGatewayBinary: () => "/tmp/not-used" }));
// 磁盘换成内存，避免测试读写真实的 ~/.vetta。
vi.mock("./config-store.js", async (importOriginal) => ({
	...(await importOriginal<typeof import("./config-store.js")>()),
	loadImConfig: () => mocks.config,
	saveImConfig: (config: unknown) => {
		mocks.config = config;
	},
}));
vi.mock("./credential-store.js", async (importOriginal) => ({
	...(await importOriginal<typeof import("./credential-store.js")>()),
	loadCredentials: () => mocks.credentials,
	saveCredentials: (credentials: unknown) => {
		mocks.credentials = credentials;
		return { mode: "plaintext" };
	},
}));
vi.mock("./sidecar-manager.js", () => ({
	SidecarManager: class {
		constructor(opts: { hooks: unknown }) {
			mocks.hooks = opts.hooks;
		}
		start = vi.fn();
		stop = vi.fn();
		rememberConfig = mocks.rememberConfig;
		getCurrentChild = () => undefined;
	},
}));

import { defaultImConfig } from "./config-store.js";
import { ImHost } from "./index.js";

const savedConfig = () => mocks.config as ImConfig;

describe("飞书允许账号和密钥在保存设置后保留", () => {
	let host: ImHost;

	beforeEach(() => {
		mocks.config = { ...defaultImConfig(), transport: "feishu" } satisfies ImConfig;
		mocks.credentials = {} satisfies ImCredentials;
		mocks.rememberConfig.mockClear();
		host = new ImHost();
		(mocks.hooks as SidecarHooks).onFeishuBound?.({
			appId: "cli_a",
			appSecret: "secret",
			tenantBrand: "feishu",
			openId: "ou_owner",
		} as Parameters<NonNullable<SidecarHooks["onFeishuBound"]>>[0]);
	});

	it("扫码绑定后原样保存飞书表单，不丢扫码人", async () => {
		await host.setConfig({ enabled: false, feishu: { appId: "cli_a", appSecret: "secret" } });

		expect(savedConfig().feishu.allowedUserIds).toEqual(["ou_owner"]);
	});

	it("扫码结果同步给网关的启动配置，网关重启后仍认得扫码人", () => {
		expect(mocks.rememberConfig).toHaveBeenLastCalledWith(
			expect.objectContaining({
				feishu: expect.objectContaining({ appId: "cli_a", appSecret: "secret", allowedUserIds: ["ou_owner"] }),
			}),
		);
	});

	it("把飞书和微信的名单交给设置页，避免误报名单为空", () => {
		(mocks.hooks as SidecarHooks).onWechatBound?.({
			ilink_bot_id: "bot",
			ilink_user_id: "wx_owner",
		} as Parameters<NonNullable<SidecarHooks["onWechatBound"]>>[0]);

		const shown = host.getPublicConfig();

		expect(shown.feishu.allowedUserIds).toEqual(["ou_owner"]);
		expect(shown.wechat.allowedUserIds).toEqual(["wx_owner"]);
	});

	it("没带密钥的修改保留已存密钥，换应用时不沿用旧密钥", async () => {
		await host.setConfig({
			enabled: false,
			feishu: { appId: "cli_a", appSecret: "secret", verificationToken: "token", encryptKey: "key" },
		});

		await host.setConfig({ enabled: false, feishu: { appId: "cli_a" } });
		expect((mocks.credentials as ImCredentials).feishu).toEqual({
			appSecret: "secret",
			verificationToken: "token",
			encryptKey: "key",
		});

		await host.setConfig({ enabled: false, feishu: { appId: "cli_b" } });
		expect((mocks.credentials as ImCredentials).feishu).toEqual({
			appSecret: "",
			verificationToken: undefined,
			encryptKey: undefined,
		});
	});

	it("换成另一个应用时清空名单，因为 open_id 只在原应用内有效", async () => {
		await host.setConfig({ enabled: false, feishu: { appId: "cli_b", appSecret: "other" } });

		expect(savedConfig().feishu).toEqual({ appId: "cli_b", baseUrl: undefined, allowedUserIds: undefined });
	});
});
