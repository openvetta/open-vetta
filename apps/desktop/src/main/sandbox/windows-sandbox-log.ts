import { closeSync, fstatSync, openSync, readSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

/** 只取日志末尾：沙盒日志只增不减，排查安装失败看最近的就够。 */
const MAX_TAIL_BYTES = 512 * 1024;

export interface SandboxLogFile {
	readonly name: string;
	readonly content: string;
}

/** 沙盒组件的状态目录。我们启动它时没有传 `--codex-home`，它按 CODEX_HOME、~/.codex 的顺序取。 */
function windowsSandboxStateDir(): string {
	return join(process.env.CODEX_HOME || join(homedir(), ".codex"), ".sandbox");
}

/**
 * 去掉日志里记录的命令原文（START / SUCCESS / FAILURE）：命令里可能带密钥，而且这份日志与本机的 Codex 共用。
 * 命令可能换行，所以没有时间戳开头的续行跟随它所属的那一条。
 */
export function withoutCommandEntries(log: string): string {
	let keep = false;
	return log
		.split(/\r?\n/)
		.filter((line) => {
			if (/^\[\d{4}-\d{2}-\d{2}/.test(line)) keep = !/^\[[^\]]*\] (START|SUCCESS|FAILURE): /.test(line);
			return keep;
		})
		.join("\n");
}

function readTail(path: string): string | null {
	let fd: number | undefined;
	try {
		fd = openSync(path, "r");
		const size = fstatSync(fd).size;
		const buffer = Buffer.alloc(Math.min(size, MAX_TAIL_BYTES));
		const read = readSync(fd, buffer, 0, buffer.length, size - buffer.length);
		return buffer.toString("utf-8", 0, read);
	} catch {
		// 从没启动过沙盒，或没有读取权限。
		return null;
	} finally {
		if (fd !== undefined) closeSync(fd);
	}
}

/** Windows 沙盒安装过程的日志与最近一次失败报告；探测只能拿到退出码，真正的原因写在这里。 */
export function readWindowsSandboxLogs(stateDir: string = windowsSandboxStateDir()): SandboxLogFile[] {
	const files: SandboxLogFile[] = [];
	const log = readTail(join(stateDir, "sandbox.log"));
	if (log !== null) files.push({ name: "sandbox.log", content: withoutCommandEntries(log) });
	const report = readTail(join(stateDir, "setup_error.json"));
	if (report !== null) files.push({ name: "setup_error.json", content: report });
	return files;
}
