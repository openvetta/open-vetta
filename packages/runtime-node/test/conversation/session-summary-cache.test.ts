import { mkdtemp, readdir, readFile, rm, stat, utimes, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { StoredSessionEvent } from "@vetta/runtime-core/kernel";
import { afterEach, describe, expect, it, vi } from "vitest";
import { FileConversationRepository } from "../../src/conversation/index.js";

const temporaryRoots: string[] = [];
/** 固定到整秒，改写后才能把修改时间原样还原。 */
const PINNED = new Date("2030-01-01T00:00:00.000Z");

afterEach(async () => {
	await Promise.all(temporaryRoots.splice(0).map((root) => rm(root, { force: true, recursive: true })));
});

describe("session summaries across restarts", () => {
	it("lists unchanged sessions after a restart without reading them again", async () => {
		const { cwd, sessionDir, summaryCacheDirectory } = await createWorkspace();
		const path = await createSession(sessionDir, cwd, "one", "alpha question");
		const before = await listAfterRestart(cwd, sessionDir, summaryCacheDirectory);
		expect(before).toMatchObject([{ id: "one", firstMessage: "alpha question", modifiedAt: 110 }]);

		// 大小和修改时间都不变的改写只有真的重读文件才看得到，用它证明没有重读。
		await rewriteKeepingFingerprint(path, "alpha question", "bravo question");

		expect(await listAfterRestart(cwd, sessionDir, summaryCacheDirectory)).toEqual(before);
	});

	it("picks up sessions that were changed, added or deleted since the last run", async () => {
		const { cwd, sessionDir, summaryCacheDirectory } = await createWorkspace();
		const changed = await createSession(sessionDir, cwd, "changed", "old question");
		const deleted = await createSession(sessionDir, cwd, "deleted", "private question");
		await listAfterRestart(cwd, sessionDir, summaryCacheDirectory);

		await writeFile(changed, (await readFile(changed, "utf8")).replace("old question", "a longer question"));
		await rm(deleted);
		await createSession(sessionDir, cwd, "added", "new question");

		const sessions = await listAfterRestart(cwd, sessionDir, summaryCacheDirectory);
		expect(new Map(sessions.map(({ id, firstMessage }) => [id, firstMessage]))).toEqual(
			new Map([
				["changed", "a longer question"],
				["added", "new question"],
			]),
		);
		// 删掉的会话不能在缓存里留下内容。
		expect(await readCacheText(summaryCacheDirectory)).not.toContain("private question");
	});

	it.each(["not json", '{"version":0,"sessions":[]}', '{"version":1,"sessions":[{"name":1}]}'])(
		"rebuilds the list when the cache file is unusable: %s",
		async (content) => {
			const { cwd, sessionDir, summaryCacheDirectory } = await createWorkspace();
			await createSession(sessionDir, cwd, "one", "alpha question");
			const before = await listAfterRestart(cwd, sessionDir, summaryCacheDirectory);
			const [name] = await readdir(summaryCacheDirectory);
			await writeFile(join(summaryCacheDirectory, name as string), content);

			expect(await listAfterRestart(cwd, sessionDir, summaryCacheDirectory)).toEqual(before);
			expect(await readCacheText(summaryCacheDirectory)).toContain("alpha question");
		},
	);

	it("still lists sessions when the cache cannot be written", async () => {
		const { cwd, sessionDir, summaryCacheDirectory } = await createWorkspace();
		await createSession(sessionDir, cwd, "one", "alpha question");
		await writeFile(summaryCacheDirectory, "a file where the directory should be");

		expect(await listAfterRestart(cwd, sessionDir, summaryCacheDirectory)).toMatchObject([{ id: "one" }]);
	});
});

/** 重新加载模块，进程内的缓存随之清空，等同于重启应用。 */
async function listAfterRestart(cwd: string, sessionDir: string, summaryCacheDirectory: string) {
	vi.resetModules();
	const { FileConversationRuntimeSessionCatalog } = await import("../../src/conversation/index.js");
	return new FileConversationRuntimeSessionCatalog({ summaryCacheDirectory }).listSessions(cwd, sessionDir);
}

async function createWorkspace() {
	const root = await mkdtemp(join(tmpdir(), "vetta-session-summaries-"));
	temporaryRoots.push(root);
	return {
		cwd: join(root, "workspace"),
		sessionDir: join(root, "sessions"),
		summaryCacheDirectory: join(root, "summaries"),
	};
}

async function createSession(rootDir: string, cwd: string, sessionId: string, text: string): Promise<string> {
	const repository = new FileConversationRepository({ rootDir });
	const events: StoredSessionEvent[] = [
		{ type: "turn.started", sessionId, turnId: "turn-1", snapshotId: "snapshot-1", timestamp: 100 },
		{
			type: "message.appended",
			sessionId,
			turnId: "turn-1",
			message: { role: "user", content: text, timestamp: 110 },
			timestamp: 110,
		},
	];
	await repository.create({ sessionId, createdAt: 10, cwd });
	await repository.append(sessionId, 0, events);
	const path = repository.resolveConversationPath(sessionId);
	await repository.close();
	await utimes(path, PINNED, PINNED);
	return path;
}

async function rewriteKeepingFingerprint(path: string, from: string, to: string): Promise<void> {
	const { size } = await stat(path);
	await writeFile(path, (await readFile(path, "utf8")).replace(from, to));
	await utimes(path, PINNED, PINNED);
	expect((await stat(path)).size).toBe(size);
}

async function readCacheText(directory: string): Promise<string> {
	const names = await readdir(directory);
	return (await Promise.all(names.map((name) => readFile(join(directory, name), "utf8")))).join("\n");
}
