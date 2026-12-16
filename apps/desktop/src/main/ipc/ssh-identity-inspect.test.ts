import { chmod, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
	handlers: new Map<string, (...args: unknown[]) => unknown>(),
	removeHandler: vi.fn(),
}));

vi.mock("electron", () => ({
	ipcMain: {
		handle: (channel: string, handler: (...args: unknown[]) => unknown) => mocks.handlers.set(channel, handler),
		removeHandler: (channel: string) => {
			mocks.handlers.delete(channel);
			mocks.removeHandler(channel);
		},
	},
}));
// 只替换测试不触及的宿主装配；被测的私钥检查走真实实现与真实文件系统。
vi.mock("@vetta/runtime-node/coding", () => ({ listWslDistros: vi.fn(async () => []) }));
vi.mock("../credentials/desktop-credential-vault.js", () => ({
	getDesktopCredentialVault: () => ({ put: vi.fn(), remove: vi.fn() }),
}));
vi.mock("../ssh/port-forward-service.js", () => ({ getSshPortForwardService: () => ({}) }));
vi.mock("../ssh/ssh-host-probe.js", () => ({ probeSshHost: vi.fn() }));
vi.mock("../ssh/ssh-host-service.js", () => ({ SshHostRebindError: class SshHostRebindError extends Error {} }));
vi.mock("../ssh/ssh-host-service-instance.js", () => ({
	getSshHostService: () => ({}),
	listSshConfigAliases: vi.fn(async () => []),
}));
vi.mock("../ssh/ssh-prompt-service.js", () => ({ sshCredentialRef: (id: string, kind: string) => `${id}:${kind}` }));
vi.mock("../ssh/ssh-runtime.js", () => ({
	getSshConnection: vi.fn(),
	getSshHostStatus: vi.fn(),
}));

const { registerSshIpc } = await import("./ssh");

const posixOnly = process.platform === "win32" ? it.skip : it;

describe("ssh inspect-identity-file IPC", () => {
	let dir: string;

	beforeEach(async () => {
		mocks.handlers.clear();
		mocks.removeHandler.mockClear();
		dir = await mkdtemp(join(tmpdir(), "vetta-ssh-inspect-"));
		registerSshIpc();
	});

	afterEach(async () => {
		await rm(dir, { recursive: true, force: true });
	});

	it("可读的私钥经 handler 返回 ok 与解析后的路径", async () => {
		const key = join(dir, "id_ed25519");
		await writeFile(key, "PRIVATE KEY");
		await chmod(key, 0o600);

		const handler = mocks.handlers.get("vetta:ssh:inspect-identity-file");
		await expect(handler?.({}, `"${key}"`)).resolves.toEqual({ ok: true, resolvedPath: key });
	});

	it("找不到文件时 handler 原样带回 not-found，而不是吞掉错误", async () => {
		const handler = mocks.handlers.get("vetta:ssh:inspect-identity-file");
		const missing = join(dir, "missing");

		await expect(handler?.({}, missing)).resolves.toMatchObject({
			ok: false,
			resolvedPath: missing,
			error: "not-found",
		});
	});

	it("目录不算私钥文件", async () => {
		const handler = mocks.handlers.get("vetta:ssh:inspect-identity-file");
		await expect(handler?.({}, dir)).resolves.toMatchObject({ ok: false, error: "not-a-file" });
	});

	posixOnly("权限过宽只作为 warning 传给界面，handler 不丢字段", async () => {
		const key = join(dir, "id_rsa");
		await writeFile(key, "PRIVATE KEY");
		await chmod(key, 0o644);

		const handler = mocks.handlers.get("vetta:ssh:inspect-identity-file");
		await expect(handler?.({}, key)).resolves.toMatchObject({
			ok: true,
			warning: "permissions-too-open",
		});
	});

	it("非字符串路径按空路径处理", async () => {
		const handler = mocks.handlers.get("vetta:ssh:inspect-identity-file");
		await expect(handler?.({}, { path: "nope" })).resolves.toMatchObject({ ok: false, error: "empty" });
	});

	it("teardown 移除检查通道", () => {
		const teardown = registerSshIpc();
		expect(mocks.handlers.has("vetta:ssh:inspect-identity-file")).toBe(true);
		teardown();
		expect(mocks.handlers.has("vetta:ssh:inspect-identity-file")).toBe(false);
	});
});
