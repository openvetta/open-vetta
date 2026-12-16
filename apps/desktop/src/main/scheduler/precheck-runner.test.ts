import { EventEmitter } from "node:events";
import { PassThrough } from "node:stream";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
	spawn: vi.fn(),
}));

vi.mock("node:child_process", () => ({ spawn: mocks.spawn }));

import { AUTOMATION_PRECHECK_OUTPUT_LIMIT, runAutomationPrecheck } from "./precheck-runner.js";

class FakeChild extends EventEmitter {
	readonly stdout = new PassThrough();
	readonly stderr = new PassThrough();
	killedWith: string | number | undefined;
	readonly kill = vi.fn((signal?: string | number) => {
		this.killedWith = signal;
		return true;
	});
}

function installChild(): FakeChild {
	const child = new FakeChild();
	mocks.spawn.mockReturnValue(child);
	return child;
}

beforeEach(() => {
	vi.clearAllMocks();
});

afterEach(() => {
	vi.useRealTimers();
});

describe("runAutomationPrecheck", () => {
	it("runs in the target directory with the user shell and passes on exit code 0", async () => {
		const child = installChild();
		const promise = runAutomationPrecheck({ command: "git diff --quiet" }, "C:/repo");
		const [file, args, options] = mocks.spawn.mock.calls[0] as [string, string[], Record<string, unknown>];

		if (process.platform === "win32") {
			expect(file).toBe(process.env.ComSpec || "cmd.exe");
			expect(args).toEqual(["/d", "/s", "/c", "git diff --quiet"]);
		} else {
			expect(file).toBe(process.env.SHELL || "/bin/sh");
			expect(args).toEqual(["-lc", "git diff --quiet"]);
		}
		expect(options).toMatchObject({
			cwd: "C:/repo",
			windowsHide: true,
			stdio: ["ignore", "pipe", "pipe"],
		});
		expect(options.env).toBeDefined();

		child.stdout.emit("data", Buffer.from("checking"));
		child.emit("close", 0);
		await expect(promise).resolves.toEqual({ kind: "passed" });
	});

	it("strips npm_config_prefix from the child environment while preserving other variables", async () => {
		const originalLower = process.env.npm_config_prefix;
		const originalUpper = process.env.NPM_CONFIG_PREFIX;
		const originalKeep = process.env.VETTA_PRECHECK_TEST_KEEP;
		process.env.npm_config_prefix = "/opt/homebrew";
		process.env.NPM_CONFIG_PREFIX = "/opt/homebrew";
		process.env.VETTA_PRECHECK_TEST_KEEP = "preserved";
		try {
			const child = installChild();
			const promise = runAutomationPrecheck({ command: "true" }, "C:/repo");
			const [, , options] = mocks.spawn.mock.calls[0] as [string, string[], { env?: NodeJS.ProcessEnv }];
			expect(options.env).toBeDefined();
			expect(options.env?.npm_config_prefix).toBeUndefined();
			expect(options.env?.NPM_CONFIG_PREFIX).toBeUndefined();
			expect(options.env?.VETTA_PRECHECK_TEST_KEEP).toBe("preserved");

			child.emit("close", 0);
			await expect(promise).resolves.toEqual({ kind: "passed" });
		} finally {
			if (originalLower === undefined) delete process.env.npm_config_prefix;
			else process.env.npm_config_prefix = originalLower;
			if (originalUpper === undefined) delete process.env.NPM_CONFIG_PREFIX;
			else process.env.NPM_CONFIG_PREFIX = originalUpper;
			if (originalKeep === undefined) delete process.env.VETTA_PRECHECK_TEST_KEEP;
			else process.env.VETTA_PRECHECK_TEST_KEEP = originalKeep;
		}
	});

	it("skips a non-zero exit with the combined output summary", async () => {
		const child = installChild();
		const promise = runAutomationPrecheck({ command: "check" }, "C:/repo");

		child.stdout.emit("data", Buffer.from("  no open issues\n"));
		child.stderr.emit("data", Buffer.from("exit 1\n"));
		child.emit("close", 1);

		await expect(promise).resolves.toEqual({
			kind: "skip",
			exitCode: 1,
			output: "no open issues\nexit 1",
		});
	});

	it("keeps the tail of long command output", async () => {
		const child = installChild();
		const promise = runAutomationPrecheck({ command: "check" }, "C:/repo");

		child.stdout.emit("data", Buffer.from(`${"x".repeat(3000)}END`));
		child.emit("close", 2);

		const result = await promise;
		expect(result.kind).toBe("skip");
		if (result.kind !== "skip") return;
		expect(result.output).toHaveLength(AUTOMATION_PRECHECK_OUTPUT_LIMIT);
		expect(result.output.startsWith("…")).toBe(true);
		expect(result.output.endsWith("END")).toBe(true);
	});

	it("times out with the configured or default timeout and kills the child", async () => {
		vi.useFakeTimers();
		const child = installChild();
		const promise = runAutomationPrecheck({ command: "slow" }, "C:/repo");
		let settled = false;
		void promise.then(() => {
			settled = true;
		});

		await vi.advanceTimersByTimeAsync(29_999);
		expect(settled).toBe(false);
		child.stdout.emit("data", Buffer.from("still running"));
		await vi.advanceTimersByTimeAsync(1);

		expect(child.killedWith).toBe("SIGKILL");
		await expect(promise).resolves.toEqual({
			kind: "timeout",
			timeoutSeconds: 30,
			output: "still running",
		});
	});

	it("uses an explicit timeout in seconds", async () => {
		vi.useFakeTimers();
		const child = installChild();
		const promise = runAutomationPrecheck({ command: "slow", timeoutSeconds: 5 }, "C:/repo");

		await vi.advanceTimersByTimeAsync(5_000);

		expect(child.killedWith).toBe("SIGKILL");
		await expect(promise).resolves.toEqual({ kind: "timeout", timeoutSeconds: 5, output: "" });
	});

	it("reports spawn failures as launch-failed", async () => {
		const child = installChild();
		const errored = runAutomationPrecheck({ command: "check" }, "C:/repo");
		child.emit("error", new Error("spawn ENOENT"));
		await expect(errored).resolves.toMatchObject({
			kind: "launch-failed",
			error: "spawn ENOENT",
		});

		mocks.spawn.mockImplementationOnce(() => {
			throw new Error("invalid spawn");
		});
		await expect(runAutomationPrecheck({ command: "check" }, "C:/repo")).resolves.toMatchObject({
			kind: "launch-failed",
			error: "invalid spawn",
		});
	});

	it("aborts a running command and does not spawn when already aborted", async () => {
		const controller = new AbortController();
		const child = installChild();
		const promise = runAutomationPrecheck({ command: "slow" }, "C:/repo", controller.signal);

		controller.abort();
		expect(child.killedWith).toBe("SIGKILL");
		await expect(promise).resolves.toEqual({ kind: "aborted", output: "" });

		mocks.spawn.mockImplementationOnce(() => {
			throw new Error("must not spawn an already aborted precheck");
		});
		await expect(runAutomationPrecheck({ command: "slow" }, "C:/repo", AbortSignal.abort())).resolves.toEqual({
			kind: "aborted",
			output: "",
		});
	});
});
