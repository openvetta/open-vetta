import { spawnSync } from "node:child_process";
import { describe, expect, it } from "vitest";
import type { SshProcessInvocation, SshProcessResult, SshProcessRunner } from "./process-runner.js";
import { unwrapLoginShellCommand } from "./testing.js";
import { WslConnection } from "./wsl-connection.js";

function encode(text: string): Uint8Array {
	return new TextEncoder().encode(text);
}

function ok(stdout = ""): SshProcessResult {
	return { exitCode: 0, stdout: encode(stdout), stderr: "", aborted: false };
}

function createRunner(reply: (remoteCommand: string) => SshProcessResult): {
	runner: SshProcessRunner;
	calls: SshProcessInvocation[];
} {
	const calls: SshProcessInvocation[] = [];
	const runner: SshProcessRunner = {
		run: async (invocation) => {
			calls.push(invocation);
			return reply(unwrapLoginShellCommand(String(invocation.argv.at(-1))));
		},
	};
	return { runner, calls };
}

const host = { id: "wsl-ubuntu", label: "WSL：Ubuntu", distro: "Ubuntu" };

function connect(reply: (remoteCommand: string) => SshProcessResult) {
	const { runner, calls } = createRunner(reply);
	return { connection: new WslConnection(host, { runner }), calls };
}

describe("WSL 连接（替身 runner）", () => {
	it("把命令串交给 wsl.exe 的 exec 形式（`--` 会重解析参数，必须用 `--exec`）", async () => {
		const { connection, calls } = connect(() => ok(""));
		await connection.exec("echo hi");

		const argv = calls.at(-1)?.argv ?? [];
		expect(argv.slice(0, 5)).toEqual(["-d", "Ubuntu", "--exec", "/bin/sh", "-c"]);
	});

	it("cwd 由共享的远端脚本负责，不需要 WSL 的 --cd", async () => {
		const { connection, calls } = connect(() => ok("Linux\nx86_64\n"));
		await connection.exec("echo hi", { cwd: "/srv/app" });

		const command = String(calls.at(-1)?.argv.at(-1));
		expect(command).toMatch(/cd .*\/srv\/app/);
	});

	it("文件操作复用同一套远端命令（读写走原始字节，不经过登录 shell）", async () => {
		const { connection, calls } = connect((command) => (command.startsWith("cat ") ? ok("内容") : ok("")));

		await expect(connection.readFile("/srv/app/a.txt")).resolves.toEqual(encode("内容"));
		expect(unwrapLoginShellCommand(String(calls.at(-1)?.argv.at(-1)))).toContain("cat -- '/srv/app/a.txt'");
	});

	it("平台探测认出 Linux，不需要特殊分支", async () => {
		const { connection } = connect(() => ok("Linux\nx86_64\n"));

		await expect(connection.probePlatform()).resolves.toMatchObject({ os: "Linux", statFlavor: "gnu" });
	});

	it("端口转发直接视为完成：WSL 2 的端口本来就在本机 localhost 上", async () => {
		const { connection, calls } = connect(() => ok("Linux\nx86_64\n"));

		await expect(connection.forwardPort(5173, 5173)).resolves.toBeUndefined();
		// 没有为转发起任何进程。
		expect(calls.filter((call) => String(call.argv.at(-1)).includes("-L"))).toEqual([]);
	});

	it("交互式终端不走这条连接，明确报错而不是起一个假的 pty", async () => {
		const { connection } = connect(() => ok(""));

		await expect(connection.openPty()).rejects.toThrow(/opened through a local pty/);
	});
});

/**
 * 本机装了 WSL 发行版时才跑：这一层证明的是「命令串真的交给了发行版的 /bin/sh」，
 * 替身 runner 证明不了。没有 WSL 的环境（Linux CI、未装 WSL 的 Windows）整体跳过。
 */
function detectDistro(): string | undefined {
	if (process.platform !== "win32") return undefined;
	const probe = spawnSync("wsl.exe", ["-l", "-q"], {
		encoding: "utf8",
		env: { ...process.env, WSL_UTF8: "1" },
		timeout: 15_000,
	});
	if (probe.status !== 0 || !probe.stdout) return undefined;
	return probe.stdout
		.split(/\r?\n/)
		.map((line) => line.trim())
		.find((line) => line.length > 0);
}

const distro = detectDistro();

/** 每次调用都要 spawn 一个 wsl.exe，测试并行时默认 5s 不够。 */
const REAL_DISTRO_TIMEOUT_MS = 30_000;

describe.skipIf(!distro)("WSL 连接（真实发行版）", () => {
	const connection = new WslConnection({ id: "wsl-real", label: "WSL：真实发行版", distro: distro ?? "" });
	const workingDirectory = "/tmp/vetta-wsl-connection-test";

	it("探测到 Linux 平台", { timeout: REAL_DISTRO_TIMEOUT_MS }, async () => {
		await expect(connection.probePlatform()).resolves.toMatchObject({ os: "Linux" });
	});

	it("在发行版的家目录里展开 ~", { timeout: REAL_DISTRO_TIMEOUT_MS }, async () => {
		await expect(connection.expandRemotePath("~/x")).resolves.toMatch(/^\/.*\/x$/);
	});

	it("命令真的在发行版里执行，cwd 生效，退出码透传", { timeout: REAL_DISTRO_TIMEOUT_MS }, async () => {
		const chunks: Uint8Array[] = [];
		const result = await connection.exec("pwd; exit 3", {
			cwd: "/tmp",
			onStdout: (chunk) => chunks.push(chunk),
		});

		expect(result.exitCode).toBe(3);
		expect(Buffer.concat(chunks).toString("utf8").trim()).toBe("/tmp");
	});

	it("客户端诊断被过滤掉，命令自己的 stderr 保留", { timeout: REAL_DISTRO_TIMEOUT_MS }, async () => {
		const result = await connection.exec("echo 错误信息 >&2");

		expect(result.stderr.trim()).toBe("错误信息");
		expect(result.stderr).not.toMatch(/^wsl[:：]/m);
	});

	it("写入、读回、stat 与列目录都落在发行版文件系统上", { timeout: REAL_DISTRO_TIMEOUT_MS }, async () => {
		await connection.makeDirectory(workingDirectory);
		try {
			await connection.writeFile(`${workingDirectory}/a.txt`, encode("发行版内容"));
			await expect(Buffer.from(await connection.readFile(`${workingDirectory}/a.txt`)).toString("utf8")).toBe(
				"发行版内容",
			);
			await expect(connection.stat(`${workingDirectory}/a.txt`)).resolves.toMatchObject({ kind: "file" });
			await expect(connection.listDirectory(workingDirectory)).resolves.toMatchObject([
				expect.objectContaining({ name: "a.txt" }),
			]);
		} finally {
			await connection.remove(workingDirectory);
		}
	});
});
