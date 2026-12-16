import { execFile, execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { performance } from "node:perf_hooks";
import { nodeErrorCode } from "./node-error-code.js";

export interface LocalProcessInspection {
	readonly alive: boolean;
	readonly startedAtMs?: number;
}

export function currentProcessStartedAtMs(): number {
	return Math.floor(performance.timeOrigin);
}

/**
 * 异步检查同机进程是否存活及其启动时间，避免在 Electron 主进程 UI 线程上
 * 同步拉起 `powershell.exe` / `ps` 导致 Windows 窗口「未响应」。
 */
export async function inspectLocalProcessAsync(pid: number): Promise<LocalProcessInspection> {
	if (!Number.isInteger(pid) || pid <= 0) return { alive: false };
	if (pid === process.pid) return { alive: true, startedAtMs: currentProcessStartedAtMs() };
	if (process.platform === "win32") {
		const inspection = await inspectWindowsProcessAsync(pid);
		if (inspection.kind === "alive") return { alive: true, startedAtMs: inspection.startedAtMs };
		if (inspection.kind === "dead") return { alive: false };
		return { alive: isPidSignallable(pid) };
	}
	if (!isPidSignallable(pid)) return { alive: false };
	try {
		if (process.platform === "linux") {
			return { alive: true, startedAtMs: await readLinuxProcessStartedAtMsAsync(pid) };
		}
		if (process.platform === "darwin") {
			return { alive: true, startedAtMs: await readDarwinProcessStartedAtMsAsync(pid) };
		}
	} catch {
		return { alive: true };
	}
	return { alive: true };
}

function isPidSignallable(pid: number): boolean {
	try {
		process.kill(pid, 0);
		return true;
	} catch (error) {
		return process.platform !== "win32" && nodeErrorCode(error) === "EPERM";
	}
}

export function isLocalProcessAlive(pid: number): boolean {
	if (!Number.isInteger(pid) || pid <= 0) return false;
	if (process.platform === "win32") {
		const inspection = inspectWindowsProcess(pid);
		if (inspection.kind !== "unknown") return inspection.kind === "alive";
		try {
			process.kill(pid, 0);
			return true;
		} catch {
			return false;
		}
	}
	try {
		process.kill(pid, 0);
		return true;
	} catch (error) {
		return nodeErrorCode(error) === "EPERM";
	}
}

export function readLocalProcessStartedAtMs(pid: number): number | undefined {
	if (!Number.isInteger(pid) || pid <= 0) return undefined;
	if (pid === process.pid) return currentProcessStartedAtMs();
	try {
		if (process.platform === "linux") return readLinuxProcessStartedAtMs(pid);
		if (process.platform === "darwin") return readDarwinProcessStartedAtMs(pid);
		if (process.platform === "win32") {
			const result = inspectWindowsProcess(pid);
			return result.kind === "alive" ? result.startedAtMs : undefined;
		}
	} catch {
		return undefined;
	}
	return undefined;
}

function parseLinuxProcessStartedAtMs(statRaw: string, uptimeRaw: string): number | undefined {
	const commandEnd = statRaw.lastIndexOf(")");
	if (commandEnd < 0) return undefined;
	const fields = statRaw.slice(commandEnd + 2).split(/\s+/);
	const startTicks = Number(fields[19]);
	const uptimeSeconds = Number(uptimeRaw.split(/\s+/)[0]);
	if (!Number.isFinite(startTicks) || !Number.isFinite(uptimeSeconds)) return undefined;
	return Math.floor(Date.now() - uptimeSeconds * 1000 + (startTicks / 100) * 1000);
}

function readLinuxProcessStartedAtMs(pid: number): number | undefined {
	return parseLinuxProcessStartedAtMs(readFileSync(`/proc/${pid}/stat`, "utf8"), readFileSync("/proc/uptime", "utf8"));
}

async function readLinuxProcessStartedAtMsAsync(pid: number): Promise<number | undefined> {
	const [statRaw, uptimeRaw] = await Promise.all([
		readFile(`/proc/${pid}/stat`, "utf8"),
		readFile("/proc/uptime", "utf8"),
	]);
	return parseLinuxProcessStartedAtMs(statRaw, uptimeRaw);
}

function parseDarwinElapsedSeconds(raw: string): number | undefined {
	const elapsedSeconds = Number(raw.trim());
	return Number.isFinite(elapsedSeconds) && elapsedSeconds >= 0
		? Math.floor(Date.now() - elapsedSeconds * 1000)
		: undefined;
}

function readDarwinProcessStartedAtMs(pid: number): number | undefined {
	return parseDarwinElapsedSeconds(
		execFileSync("ps", ["-p", String(pid), "-o", "etimes="], { encoding: "utf8", timeout: 2000 }),
	);
}

function readDarwinProcessStartedAtMsAsync(pid: number): Promise<number | undefined> {
	return new Promise((resolve) => {
		execFile("ps", ["-p", String(pid), "-o", "etimes="], { encoding: "utf8", timeout: 2000 }, (error, stdout) => {
			if (error) {
				resolve(undefined);
				return;
			}
			resolve(parseDarwinElapsedSeconds(stdout));
		});
	});
}

type WindowsProcessInspection =
	| { readonly kind: "alive"; readonly startedAtMs: number }
	| { readonly kind: "dead" | "unknown" };

function windowsProcessCommand(pid: number): string[] {
	return [
		"-NoProfile",
		"-NonInteractive",
		"-Command",
		`$p = Get-Process -Id ${pid} -ErrorAction SilentlyContinue; if ($null -eq $p -or $null -eq $p.StartTime) { 'DEAD' } else { [int64]([DateTimeOffset]$p.StartTime).ToUnixTimeMilliseconds() }`,
	];
}

function parseWindowsProcessOutput(raw: string): WindowsProcessInspection {
	const output = raw.trim();
	if (!output || output === "DEAD") return { kind: "dead" };
	const startedAtMs = Number(output);
	return Number.isFinite(startedAtMs) && startedAtMs > 0
		? { kind: "alive", startedAtMs: Math.floor(startedAtMs) }
		: { kind: "unknown" };
}

function inspectWindowsProcess(pid: number): WindowsProcessInspection {
	try {
		return parseWindowsProcessOutput(
			execFileSync("powershell.exe", windowsProcessCommand(pid), {
				encoding: "utf8",
				timeout: 5000,
				windowsHide: true,
			}),
		);
	} catch {
		return { kind: "unknown" };
	}
}

function inspectWindowsProcessAsync(pid: number): Promise<WindowsProcessInspection> {
	return new Promise((resolve) => {
		execFile(
			"powershell.exe",
			windowsProcessCommand(pid),
			{ encoding: "utf8", timeout: 5000, windowsHide: true },
			(error, stdout) => {
				if (error) {
					resolve({ kind: "unknown" });
					return;
				}
				resolve(parseWindowsProcessOutput(stdout));
			},
		);
	});
}
