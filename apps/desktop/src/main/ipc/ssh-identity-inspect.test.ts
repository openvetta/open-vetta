import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
	handlers: new Map<string, (...args: unknown[]) => unknown>(),
	removeHandler: vi.fn(),
	inspectIdentityFile: vi.fn(async (path: string) => ({ ok: true, resolvedPath: path })),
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
vi.mock("@vetta/runtime-node/coding", () => ({ listWslDistros: vi.fn(async () => []) }));
vi.mock("../credentials/desktop-credential-vault.js", () => ({
	getDesktopCredentialVault: () => ({ put: vi.fn(), remove: vi.fn() }),
}));
vi.mock("../ssh/identity-file.js", () => ({ inspectIdentityFile: mocks.inspectIdentityFile }));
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

describe("ssh inspect-identity-file IPC", () => {
	beforeEach(() => {
		mocks.handlers.clear();
		mocks.removeHandler.mockClear();
		mocks.inspectIdentityFile.mockClear();
	});

	it("检查提交的路径，非字符串按空路径处理", async () => {
		registerSshIpc();
		const handler = mocks.handlers.get("vetta:ssh:inspect-identity-file");
		expect(handler).toBeDefined();

		const seen: string[] = [];
		mocks.inspectIdentityFile.mockImplementation(async (path: string) => {
			seen.push(path);
			return { ok: true, resolvedPath: path };
		});

		await expect(handler?.({}, "~/.ssh/id_ed25519")).resolves.toEqual({
			ok: true,
			resolvedPath: "~/.ssh/id_ed25519",
		});
		await handler?.({}, { path: "nope" });
		expect(seen).toEqual(["~/.ssh/id_ed25519", ""]);
	});

	it("teardown 移除检查通道", () => {
		const teardown = registerSshIpc();
		expect(mocks.handlers.has("vetta:ssh:inspect-identity-file")).toBe(true);
		teardown();
		expect(mocks.handlers.has("vetta:ssh:inspect-identity-file")).toBe(false);
	});
});
