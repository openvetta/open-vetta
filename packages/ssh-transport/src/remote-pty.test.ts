import { createHash } from "node:crypto";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { SshHelperClient } from "./helper-client.js";
import type { SshChannelInvocation, SshProcessChannel, SshProcessResult, SshProcessRunner } from "./process-runner.js";
import { buildTtyShellCommand } from "./remote-pty.js";
import { SshConnection } from "./ssh-connection.js";
import type { SshHost } from "./ssh-host.js";
import { unwrapLoginShellCommand } from "./testing.js";

const host: SshHost = { id: "build-01", label: "构建机", target: "build", source: "manual" };

function ok(stdout = ""): SshProcessResult {
	return { exitCode: 0, stdout: new TextEncoder().encode(stdout), stderr: "", aborted: false };
}

/** 记录打开的通道，便于断言真正发出去的 argv 与远端命令。 */
function createChannelRunner(): { runner: SshProcessRunner; channels: SshChannelInvocation[] } {
	const channels: SshChannelInvocation[] = [];
	const runner: SshProcessRunner = {
		run: async () => ok(),
		open: (invocation) => {
			channels.push(invocation);
			const channel: SshProcessChannel = {
				write: () => {},
				end: () => {},
				kill: () => {},
				exited: Promise.resolve({ exitCode: 0, stderr: "" }),
			};
			return channel;
		},
	};
	return { runner, channels };
}

describe("buildTtyShellCommand", () => {
	it("先切目录、设一次尺寸，再 exec 登录 shell", () => {
		const command = buildTtyShellCommand({ cwd: "/srv/app", cols: 100, rows: 30 });

		expect(command).toContain("cd '/srv/app'");
		expect(command).toContain("stty rows 30 cols 100");
		// exec 换掉外层 sh，SIGHUP 才能直达用户 shell。
		// biome-ignore lint/suspicious/noTemplateCurlyInString: 断言的就是交给远端 shell 展开的写法。
		expect(command).toContain('exec "${SHELL:-/bin/sh}" -l');
	});

	it("目录里的引号与空格被正确转义，不构成注入面", () => {
		const command = buildTtyShellCommand({ cwd: "/srv/it's here", cols: 80, rows: 24 });

		expect(command.startsWith("cd '/srv/it'\\''s here'")).toBe(true);
	});

	it("指定 shell 时用它，并透传环境变量", () => {
		const command = buildTtyShellCommand({
			cwd: "/srv/app",
			cols: 80,
			rows: 24,
			shell: "/bin/zsh",
			env: { LANG: "zh_CN.UTF-8" },
		});

		expect(command).toContain("export LANG='zh_CN.UTF-8';");
		expect(command).toContain("exec '/bin/zsh' -l");
	});

	it("尺寸取整，不把小数写进 stty", () => {
		const command = buildTtyShellCommand({ cwd: "/srv/app", cols: 99.7, rows: 24.2 });

		expect(command).toContain("stty rows 24 cols 99");
	});
});

describe("openPty 降级到 ssh -tt", () => {
	it("没有 helper 时走双向通道，并请求分配 tty", async () => {
		const { runner, channels } = createChannelRunner();
		const connection = new SshConnection(host, { runner, controlPath: "/tmp/cp" });

		const session = await connection.openPty({ cwd: "/srv/app", cols: 90, rows: 25 });

		expect(session.backend).toBe("tty");
		// 这条路送不进尺寸变化，必须如实上报，否则界面会假装能自适应。
		expect(session.canResize).toBe(false);
		expect(channels).toHaveLength(1);
		expect(channels[0]?.argv).toContain("-tt");
		expect(String(channels[0]?.argv.at(-1))).toContain("exec");
	});

	it("降级路径上 resize 是 no-op，不往用户正在敲的那行里注入 stty", async () => {
		const { runner, channels } = createChannelRunner();
		const connection = new SshConnection(host, { runner, controlPath: "/tmp/cp" });
		const session = await connection.openPty({ cwd: "/srv/app", cols: 90, rows: 25 });

		session.resize(120, 40);

		expect(channels).toHaveLength(1);
	});

	it("runner 不支持双向通道时明确报错，而不是静默什么都不做", async () => {
		const runner: SshProcessRunner = { run: async () => ok() };
		const connection = new SshConnection(host, { runner, controlPath: "/tmp/cp" });

		await expect(connection.openPty({ cwd: "/srv/app", cols: 80, rows: 24 })).rejects.toThrow(/interactive terminal/);
	});

	// 这条同时盯住时序：通道可能在调用方注册 onExit 之前就已经结束，
	// 直接广播会把退出丢掉，界面就永远停在「启动中」。
	it("退出先于注册也能收到退出码", async () => {
		const { runner } = createChannelRunner();
		const connection = new SshConnection(host, { runner, controlPath: "/tmp/cp" });
		const session = await connection.openPty({ cwd: "/srv/app", cols: 80, rows: 24 });

		const exit = await new Promise<{ exitCode: number | null }>((resolve) => {
			session.onExit(resolve);
		});

		expect(exit.exitCode).toBe(0);
	});

	it("跨 chunk 拆分的 UTF-8 多字节字符流式解码不产生替换符，退出时冲刷残余字节", async () => {
		let onStdout: ((chunk: Uint8Array) => void) | undefined;
		let finish: (exit: { exitCode: number | null; stderr: string }) => void = () => {};
		const exited = new Promise<{ exitCode: number | null; stderr: string }>((resolve) => {
			finish = resolve;
		});
		const runner: SshProcessRunner = {
			run: async () => ok(),
			open: (invocation) => {
				onStdout = invocation.onStdout;
				return {
					write: () => {},
					end: () => {},
					kill: () => finish({ exitCode: null, stderr: "" }),
					exited,
				};
			},
		};
		const connection = new SshConnection(host, { runner, controlPath: "/tmp/cp" });
		const session = await connection.openPty({ cwd: "/srv/app", cols: 80, rows: 24 });
		const events: string[] = [];
		session.onData((chunk) => events.push(`data:${chunk}`));
		session.onExit(({ exitCode }) => events.push(`exit:${exitCode}`));

		const bytes = Buffer.from("中文", "utf8");
		onStdout?.(bytes.subarray(0, 2));
		onStdout?.(bytes.subarray(2));
		expect(events).toEqual(["data:中文"]);

		onStdout?.(Uint8Array.from([0xe4]));
		finish({ exitCode: 0, stderr: "" });
		await exited;

		expect(events).toEqual(["data:中文", "data:\uFFFD", "exit:0"]);
	});
});

describe("openPty 经 helper 通道", () => {
	let helperDir = "";
	let helperBinary = "";
	let digest = "";

	beforeAll(() => {
		helperDir = mkdtempSync(join(tmpdir(), "vetta-pty-helper-"));
		helperBinary = join(helperDir, "vetta-ssh-helper");
		const payload = Buffer.from("fake-pty-helper");
		writeFileSync(helperBinary, payload);
		digest = createHash("sha256").update(payload).digest("hex");
	});

	afterAll(() => {
		rmSync(helperDir, { recursive: true, force: true });
	});

	function trackSubscriptions(helper: SshHelperClient): () => number {
		let active = 0;
		const wrap = (off: () => void): (() => void) => {
			active += 1;
			let detached = false;
			return () => {
				if (!detached) {
					detached = true;
					active -= 1;
				}
				off();
			};
		};
		const origOn = helper.on.bind(helper);
		const origOnClose = helper.onClose.bind(helper);
		vi.spyOn(helper, "on").mockImplementation((method, listener) => wrap(origOn(method, listener)));
		vi.spyOn(helper, "onClose").mockImplementation((listener) => wrap(origOnClose(listener)));
		return () => active;
	}

	function createHelperHarness() {
		let onStdout: ((chunk: Uint8Array) => void) | undefined;
		let finish: (exit: { exitCode: number | null; stderr: string }) => void = () => {};
		const exited = new Promise<{ exitCode: number | null; stderr: string }>((resolve) => {
			finish = resolve;
		});
		let nextPty = 0;

		const runner: SshProcessRunner = {
			run: async (invocation) => {
				const remoteCommand = unwrapLoginShellCommand(String(invocation.argv.at(-1)));
				const reply = (result: SshProcessResult): SshProcessResult => {
					if (invocation.onStdout && result.stdout.byteLength > 0) invocation.onStdout(result.stdout);
					return result;
				};
				if (remoteCommand.includes("uname -s")) return reply(ok("Linux\nx86_64\n"));
				if (remoteCommand.includes("HOME:?no home")) return reply(ok("/home/dev"));
				if (remoteCommand.includes("sha256sum")) {
					return reply(ok(`${digest}  /home/dev/.cache/vetta/helper/1.1.0/vetta-ssh-helper\n`));
				}
				return reply(ok());
			},
			open: (invocation) => {
				onStdout = invocation.onStdout;
				let buffer = "";
				return {
					write: (chunk) => {
						buffer += new TextDecoder().decode(chunk);
						let newline = buffer.indexOf("\n");
						while (newline !== -1) {
							const req = JSON.parse(buffer.slice(0, newline)) as { id: number; method: string };
							buffer = buffer.slice(newline + 1);
							const result =
								req.method === "hello"
									? { protocolVersion: "1.1.0", os: "linux", arch: "amd64", home: "/home/dev" }
									: req.method === "pty.open"
										? { id: `pty-${++nextPty}` }
										: {};
							invocation.onStdout(new TextEncoder().encode(`${JSON.stringify({ id: req.id, result })}\n`));
							newline = buffer.indexOf("\n");
						}
					},
					end: () => finish({ exitCode: 0, stderr: "" }),
					kill: () => finish({ exitCode: null, stderr: "" }),
					exited,
				};
			},
		};

		const connection = new SshConnection(host, {
			runner,
			helper: { resolveBinary: () => helperBinary },
		});

		const notify = (method: string, params: unknown): void => {
			onStdout?.(new TextEncoder().encode(`${JSON.stringify({ method, params })}\n`));
		};
		const dropChannel = (): Promise<{ exitCode: number | null; stderr: string }> => {
			finish({ exitCode: 255, stderr: "connection lost" });
			return exited;
		};

		return { connection, notify, dropChannel };
	}

	it("helper 通道断开时上报一次 exitCode: null，后续重复事件或 close 不再重复触发", async () => {
		const { connection, notify, dropChannel } = createHelperHarness();
		const session = await connection.openPty({ cwd: "/srv/app", cols: 80, rows: 24 });
		expect(session.backend).toBe("helper");
		const exits: Array<{ readonly exitCode: number | null }> = [];
		session.onExit((event) => exits.push(event));

		await dropChannel();
		expect(exits).toEqual([{ exitCode: null }]);

		notify("pty.exit", { id: "pty-1", exitCode: 0 });
		session.close();
		expect(exits).toEqual([{ exitCode: null }]);
	});

	it("pty.exit 与 session.close 都会从共享 helper 解绑全部监听器，且后续通道关闭不再触发退出", async () => {
		const { connection, notify, dropChannel } = createHelperHarness();
		const helper = await connection.helper();
		if (!helper) throw new Error("expected helper client");

		const activeSubscriptions = trackSubscriptions(helper);

		const session = await connection.openPty({ cwd: "/srv/app", cols: 80, rows: 24 });
		expect(session.backend).toBe("helper");
		const chunks: string[] = [];
		const exits: Array<{ readonly exitCode: number | null }> = [];
		session.onData((chunk) => chunks.push(chunk));
		session.onExit((event) => exits.push(event));

		expect(activeSubscriptions()).toBeGreaterThan(0);

		notify("pty.exit", { id: "pty-1", exitCode: 0 });

		expect(exits).toEqual([{ exitCode: 0 }]);
		expect(activeSubscriptions()).toBe(0);

		const closedSession = await connection.openPty({ cwd: "/srv/app", cols: 80, rows: 24 });
		const closedExits: Array<{ readonly exitCode: number | null }> = [];
		closedSession.onExit((event) => closedExits.push(event));
		expect(activeSubscriptions()).toBeGreaterThan(0);

		closedSession.close();
		expect(activeSubscriptions()).toBe(0);

		notify("pty.data", { id: "pty-1", dataB64: Buffer.from("late", "utf8").toString("base64") });
		await dropChannel();

		expect(chunks).toEqual([]);
		expect(exits).toEqual([{ exitCode: 0 }]);
		expect(closedExits).toEqual([]);
	});

	it("跨 base64 块拆分的 UTF-8 字符正确拼接，dropped > 0 与退出前正确冲刷解码器状态", async () => {
		const { connection, notify } = createHelperHarness();
		const session = await connection.openPty({ cwd: "/srv/app", cols: 80, rows: 24 });
		const events: Array<
			{ kind: "data"; chunk: string; dropped: number } | { kind: "exit"; exitCode: number | null }
		> = [];
		session.onData((chunk, dropped) => events.push({ kind: "data", chunk, dropped }));
		session.onExit(({ exitCode }) => events.push({ kind: "exit", exitCode }));

		const bytes = Buffer.from("中文", "utf8");
		notify("pty.data", { id: "pty-1", dataB64: bytes.subarray(0, 2).toString("base64") });
		notify("pty.data", { id: "pty-1", dataB64: bytes.subarray(2).toString("base64") });
		expect(events).toEqual([{ kind: "data", chunk: "中文", dropped: 0 }]);

		// 丢块前残留的半个多字节序列应在 dropped 之前独立冲刷，不能与丢块后的后续字节拼成假字符。
		notify("pty.data", { id: "pty-1", dataB64: Buffer.from([0xe4]).toString("base64") });
		notify("pty.data", {
			id: "pty-1",
			dataB64: Buffer.concat([Buffer.from([0x80, 0x80]), Buffer.from("ok", "utf8")]).toString("base64"),
			dropped: 12,
		});
		expect(events.slice(1)).toEqual([
			{ kind: "data", chunk: "\uFFFD", dropped: 0 },
			{ kind: "data", chunk: "\uFFFD\uFFFDok", dropped: 12 },
		]);

		// 即使丢块后的首块只含半个多字节字符（解码为空串），也必须把 dropped > 0 通知给上层。
		notify("pty.data", { id: "pty-1", dataB64: Buffer.from([0xe4]).toString("base64"), dropped: 4 });
		notify("pty.data", { id: "pty-1", dataB64: Buffer.from([0xb8, 0xad]).toString("base64") });
		expect(events.slice(3)).toEqual([
			{ kind: "data", chunk: "", dropped: 4 },
			{ kind: "data", chunk: "中", dropped: 0 },
		]);

		// 退出时若有残余不完整字节，应在 onExit 之前冲刷输出。
		notify("pty.data", { id: "pty-1", dataB64: Buffer.from([0xe4]).toString("base64") });
		notify("pty.exit", { id: "pty-1", exitCode: 0 });
		expect(events.slice(5)).toEqual([
			{ kind: "data", chunk: "\uFFFD", dropped: 0 },
			{ kind: "exit", exitCode: 0 },
		]);
	});
});
