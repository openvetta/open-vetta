import type { IpcRenderer } from "electron";
import { describe, expect, it, vi } from "vitest";
import { createSshApi } from "./ssh.js";

describe("createSshApi identity file contract", () => {
	it("forwards identity file inspection through the ssh inspect channel", async () => {
		const invocations: unknown[][] = [];
		const api = createSshApi({
			invoke: async (...args: unknown[]) => {
				invocations.push(args);
				return { ok: true, resolvedPath: "/home/me/.ssh/id_ed25519" };
			},
			on: vi.fn(),
			removeListener: vi.fn(),
			send: vi.fn(),
		} as unknown as IpcRenderer);

		await expect(api.ssh.inspectIdentityFile("~/.ssh/id_ed25519")).resolves.toEqual({
			ok: true,
			resolvedPath: "/home/me/.ssh/id_ed25519",
		});
		expect(invocations).toEqual([["vetta:ssh:inspect-identity-file", "~/.ssh/id_ed25519"]]);
	});
});
