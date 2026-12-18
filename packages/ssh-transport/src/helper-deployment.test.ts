import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { SshOperationAbortedError } from "./errors.js";
import { HELPER_PROTOCOL_VERSION } from "./helper-client.js";
import { connectSshHelperWithOutcome, type SshHelperBootstrapConnection } from "./helper-deployment.js";
import type { SshProcessChannel, SshProcessRunner } from "./process-runner.js";
import { SshConnection } from "./ssh-connection.js";
import type { SshHost } from "./ssh-host.js";

const tempDirs: string[] = [];

function createFakeBinary(): string {
	const dir = mkdtempSync(join(tmpdir(), "vetta-helper-deploy-test-"));
	tempDirs.push(dir);
	const file = join(dir, "vetta-ssh-helper");
	writeFileSync(file, "fake-helper-binary");
	return file;
}

afterEach(() => {
	while (tempDirs.length > 0) {
		const dir = tempDirs.pop();
		if (dir) rmSync(dir, { recursive: true, force: true });
	}
});

describe("connectSshHelperWithOutcome timeouts", () => {
	it("degrades to transient without blocking error when binary upload times out", async () => {
		const localBinary = createFakeBinary();
		const diagnostics: string[] = [];
		let uploadAborted = false;

		const connection: SshHelperBootstrapConnection = {
			host: { id: "host-1", label: "root@slow-host" },
			probePlatform: async () => ({ os: "Linux", arch: "x86_64", statFlavor: "gnu" }),
			resolveHomeDirectory: async () => "/root",
			exec: async () => ({ exitCode: 1, stdout: new Uint8Array(), stderr: "" }),
			makeDirectory: async () => {},
			writeFile: (_remotePath, _content, signal) =>
				new Promise<void>((_resolve, reject) => {
					signal?.addEventListener("abort", () => {
						uploadAborted = true;
						reject(
							new SshOperationAbortedError(
								"Remote operation on root@slow-host was cancelled.",
								"host-1",
								"aborted",
							),
						);
					});
				}),
			openChannel: () => undefined,
		};

		const outcome = await connectSshHelperWithOutcome(connection, {
			resolveBinary: () => localBinary,
			uploadTimeoutMs: 40,
			stepTimeoutMs: 200,
			onDiagnostic: (message) => diagnostics.push(message),
		});

		expect(outcome).toEqual({ kind: "transient" });
		expect(uploadAborted).toBe(true);
		expect(diagnostics.some((line) => line.includes("helper upload timed out"))).toBe(true);
	});

	it("degrades to transient without blocking error when resolveHomeDirectory times out", async () => {
		const localBinary = createFakeBinary();
		const diagnostics: string[] = [];

		const connection: SshHelperBootstrapConnection = {
			host: { id: "host-1", label: "root@slow-host" },
			probePlatform: async () => ({ os: "Linux", arch: "x86_64", statFlavor: "gnu" }),
			resolveHomeDirectory: () => new Promise<string>(() => {}),
			exec: async () => ({ exitCode: 1, stdout: new Uint8Array(), stderr: "" }),
			makeDirectory: async () => {},
			writeFile: async () => {},
			openChannel: () => undefined,
		};

		const outcome = await connectSshHelperWithOutcome(connection, {
			resolveBinary: () => localBinary,
			stepTimeoutMs: 40,
			onDiagnostic: (message) => diagnostics.push(message),
		});

		expect(outcome).toEqual({ kind: "transient" });
		expect(diagnostics.some((line) => line.includes("helper resolve-home timed out"))).toBe(true);
	});
});

describe("SshConnection viaHelper callTimeoutMs", () => {
	it("aborts with timeout and kills the stalled helper channel", async () => {
		const localBinary = createFakeBinary();
		let killCount = 0;
		let channelFeed: ((chunk: Uint8Array) => void) | undefined;

		const diagnostics: string[] = [];
		const runner: SshProcessRunner = {
			run: async ({ argv, onStdout }) => {
				const cmd = argv.at(-1) ?? "";
				if (cmd.includes("uname -s")) {
					const stdout = Buffer.from("Linux\nx86_64\n");
					onStdout?.(stdout);
					return { exitCode: 0, stdout, stderr: "", aborted: false };
				}
				if (cmd.includes("HOME:?no home")) {
					const stdout = Buffer.from("/root");
					onStdout?.(stdout);
					return { exitCode: 0, stdout, stderr: "", aborted: false };
				}
				const { createHash } = await import("node:crypto");
				const { readFileSync } = await import("node:fs");
				const digest = createHash("sha256").update(readFileSync(localBinary)).digest("hex");
				const stdout = Buffer.from(`${digest}  /root/.cache/vetta/helper/1.1.0/vetta-ssh-helper\n`);
				onStdout?.(stdout);
				return { exitCode: 0, stdout, stderr: "", aborted: false };
			},
			open: ({ onStdout }): SshProcessChannel => {
				channelFeed = onStdout;
				return {
					write: (data) => {
						const text = Buffer.from(data).toString("utf8");
						const parsed = JSON.parse(text.trim()) as { id: number; method: string };
						if (parsed.method === "hello") {
							const reply = JSON.stringify({
								id: parsed.id,
								result: {
									protocolVersion: HELPER_PROTOCOL_VERSION,
									os: "linux",
									arch: "amd64",
									home: "/root",
								},
							});
							channelFeed?.(Buffer.from(`${reply}\n`));
						}
						// Intentionally ignore fs.stat to simulate a stalled helper channel.
					},
					end: () => {},
					kill: () => {
						killCount += 1;
					},
					exited: new Promise(() => {}),
				};
			},
		};

		const host: SshHost = {
			id: "host-1",
			label: "root@stalled-host",
			target: "root@stalled-host",
			source: "manual",
		};
		const connection = new SshConnection(host, {
			runner,
			helper: {
				resolveBinary: () => localBinary,
				callTimeoutMs: 50,
				onDiagnostic: (message) => diagnostics.push(message),
			},
		});

		expect(await connection.helper(), diagnostics.join("\n")).toBeDefined();
		await expect(connection.stat("/opt/vetta")).rejects.toThrowError(SshOperationAbortedError);
		expect(killCount).toBe(1);
	});
});
