import { createHash, randomUUID } from "node:crypto";
import { mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { basename, join, resolve } from "node:path";
import type { SessionHistoryInfo } from "@vetta/runtime-core";

/** 摘要的内容或算法变了就加一，旧文件随之作废重建。 */
const SUMMARY_FILE_VERSION = 1;

/** 一个会话文件的摘要，连同判定它是否还有效的文件身份。 */
export interface StoredSessionSummary {
	readonly mtimeMs: number;
	readonly size: number;
	readonly info: SessionHistoryInfo;
}

/**
 * 会话摘要的磁盘缓存：每个会话目录一个文件，重启后不必再把整个目录的会话读一遍。
 *
 * 内容全部可由会话文件重建，所以读不出、版本不符都当作没有缓存，写失败也不影响列目录。
 * 摘要含首条消息原文，文件仅当前用户可读。
 */
export class FileSessionSummaryStore {
	constructor(private readonly directory: string) {}

	/** 同一目录可能以不同 cwd 列出，而 cwd 会进入摘要，两者共同决定缓存文件。 */
	pathFor(sessionDir: string, fallbackCwd: string): string {
		const key = createHash("sha256")
			.update(`${resolve(sessionDir)}\0${fallbackCwd}`)
			.digest("hex");
		return join(this.directory, `${key}.json`);
	}

	async read(path: string, sessionDir: string): Promise<readonly StoredSessionSummary[]> {
		try {
			const value: unknown = JSON.parse(await readFile(path, "utf8"));
			if (!isRecord(value) || value.version !== SUMMARY_FILE_VERSION || !Array.isArray(value.sessions)) return [];
			return value.sessions.filter(
				(entry): entry is StoredSessionSummary => isStoredSummary(entry) && isInDirectory(entry, sessionDir),
			);
		} catch {
			return [];
		}
	}

	async write(path: string, sessions: readonly StoredSessionSummary[]): Promise<void> {
		await mkdir(this.directory, { recursive: true });
		const temporary = `${path}.${randomUUID()}.tmp`;
		try {
			await writeFile(temporary, JSON.stringify({ version: SUMMARY_FILE_VERSION, sessions }), {
				encoding: "utf8",
				mode: 0o600,
			});
			await rename(temporary, path);
		} catch (error) {
			await rm(temporary, { force: true }).catch(() => undefined);
			throw error;
		}
	}
}

function isInDirectory({ info }: StoredSessionSummary, sessionDir: string): boolean {
	return info.path === resolve(sessionDir, basename(info.path));
}

function isStoredSummary(value: unknown): value is StoredSessionSummary {
	return (
		isRecord(value) &&
		Number.isFinite(value.mtimeMs) &&
		Number.isFinite(value.size) &&
		isRecord(value.info) &&
		isSessionHistoryInfo(value.info)
	);
}

function isSessionHistoryInfo(info: Record<string, unknown>): boolean {
	return (
		[info.id, info.path, info.cwd, info.firstMessage].every((field) => typeof field === "string") &&
		Number.isFinite(info.modifiedAt) &&
		(info.createdAt === undefined || Number.isFinite(info.createdAt)) &&
		[info.name, info.agentId, info.lastMessagePreview, info.parentSessionPath, info.parentEntryId].every(
			(field) => field === undefined || typeof field === "string",
		)
	);
}

function isRecord(value: unknown): value is Record<string, unknown> {
	return typeof value === "object" && value !== null && !Array.isArray(value);
}
