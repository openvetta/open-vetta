import { afterEach, describe, expect, it, vi } from "vitest";

const asyncCalls: Array<{ file: string; args: readonly string[]; options?: Record<string, unknown> }> = [];
const syncCalls: string[] = [];
const asyncOutputs: string[] = [];

vi.mock("node:child_process", async (importOriginal) => {
	const actual = await importOriginal<typeof import("node:child_process")>();
	return {
		...actual,
		execFile: (
			file: string,
			args: readonly string[],
			options: Record<string, unknown>,
			cb: (error: Error | null, stdout: string) => void,
		) => {
			asyncCalls.push({ file, args, options });
			cb(null, asyncOutputs.shift() ?? "");
		},
		execFileSync: (file: string) => {
			syncCalls.push(file);
			return "";
		},
	};
});

describe("inspectLocalProcessAsync on Windows", () => {
	const originalPlatform = Object.getOwnPropertyDescriptor(process, "platform");

	afterEach(() => {
		if (originalPlatform) Object.defineProperty(process, "platform", originalPlatform);
		asyncCalls.length = 0;
		syncCalls.length = 0;
		asyncOutputs.length = 0;
		vi.resetModules();
	});

	it("uses a single async powershell execFile call instead of execFileSync", async () => {
		Object.defineProperty(process, "platform", { value: "win32", configurable: true });
		asyncOutputs.push("1765800000000\r\n");

		const { inspectLocalProcessAsync } = await import("../../src/conversation/process-identity.js");
		const result = await inspectLocalProcessAsync(4321);

		expect(result).toEqual({ alive: true, startedAtMs: 1765800000000 });
		expect(syncCalls).toEqual([]);
		expect(asyncCalls).toHaveLength(1);
		expect(asyncCalls[0]).toMatchObject({
			file: "powershell.exe",
			options: { encoding: "utf8", timeout: 5000, windowsHide: true },
		});
	});

	it("returns alive: false when powershell reports DEAD", async () => {
		Object.defineProperty(process, "platform", { value: "win32", configurable: true });
		asyncOutputs.push("DEAD\r\n");

		const { inspectLocalProcessAsync } = await import("../../src/conversation/process-identity.js");
		expect(await inspectLocalProcessAsync(4321)).toEqual({ alive: false });
		expect(syncCalls).toEqual([]);
		expect(asyncCalls).toHaveLength(1);
	});
});
