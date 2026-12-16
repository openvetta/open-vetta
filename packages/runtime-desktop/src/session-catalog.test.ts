import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { ProjectInfo, RuntimeSessionCatalog, SessionHistoryInfo } from "@vetta/runtime-core";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
	DesktopRuntimeSessionCatalog,
	isSessionPathInDirectory,
	PathFilteredRuntimeSessionCatalog,
} from "./session-catalog.js";

const temporaryDirectories: string[] = [];

afterEach(async () => {
	while (temporaryDirectories.length > 0) {
		const dir = temporaryDirectories.pop();
		if (dir) await rm(dir, { recursive: true, force: true });
	}
});

describe("PathFilteredRuntimeSessionCatalog", () => {
	it("keeps IM ownership separate from Desktop Runtime ownership", async () => {
		const catalog = alwaysOwnedCatalog();
		const sessionDir = join(process.cwd(), "vetta", "im", ".vetta", "sessions");
		const imCatalog = new PathFilteredRuntimeSessionCatalog(catalog, (path) =>
			isSessionPathInDirectory(path, sessionDir),
		);
		const desktopCatalog = new PathFilteredRuntimeSessionCatalog(
			catalog,
			(path) => !isSessionPathInDirectory(path, sessionDir),
		);
		const imSession = join(sessionDir, "im.conversation.jsonl");
		const projectSession = join(process.cwd(), "project", ".vetta", "sessions", "project.conversation.jsonl");

		await expect(imCatalog.ownsSession(imSession)).resolves.toBe(true);
		await expect(desktopCatalog.ownsSession(imSession)).resolves.toBe(false);
		await expect(imCatalog.ownsSession(projectSession)).resolves.toBe(false);
		await expect(desktopCatalog.ownsSession(projectSession)).resolves.toBe(true);
	});

	it("passes a directory change through to the catalog, and refuses when that catalog cannot do it", async () => {
		const moved: Array<[string, string]> = [];
		const relocateSession = async (path: string, cwd: string) => {
			moved.push([path, cwd]);
		};
		const filtered = new PathFilteredRuntimeSessionCatalog({ ...alwaysOwnedCatalog(), relocateSession }, () => true);
		await filtered.relocateSession("/s/a.conversation.jsonl", "/worktrees/feature");
		expect(moved).toEqual([["/s/a.conversation.jsonl", "/worktrees/feature"]]);

		const unsupported = new PathFilteredRuntimeSessionCatalog(alwaysOwnedCatalog(), () => true);
		await expect(unsupported.relocateSession("/s/old.jsonl", "/elsewhere")).rejects.toThrow(
			"does not support relocation",
		);
	});
});

describe("DesktopRuntimeSessionCatalog", () => {
	it("preserves ssh:// project URIs instead of resolving them into local paths", async () => {
		const sessionDir = await mkdtemp(join(tmpdir(), "vetta-remote-catalog-"));
		temporaryDirectories.push(sessionDir);
		const sessionId = "remote-session-1";
		const encoded = Buffer.from(sessionId, "utf8").toString("base64url");
		await writeFile(
			join(sessionDir, `${encoded}.conversation.jsonl`),
			`${JSON.stringify({
				recordType: "conversation.header",
				schemaVersion: 2,
				sessionId,
				createdAt: 1,
			})}\n`,
			"utf8",
		);
		const catalog = new DesktopRuntimeSessionCatalog({
			resolveRoots: () => [{ cwd: "ssh://host-1/srv/app/", sessionDir }],
		});

		await expect(catalog.listProjects()).resolves.toEqual([{ cwd: "ssh://host-1/srv/app", sessionCount: 1 }]);
		const sessions = await catalog.listSessions("ssh://host-1/srv/app");
		expect(sessions).toHaveLength(1);
		expect(sessions[0]?.cwd).toBe("ssh://host-1/srv/app");
	});
});

function alwaysOwnedCatalog(): RuntimeSessionCatalog {
	return {
		ownsSession: vi.fn(async () => true),
		listProjects: vi.fn(async (): Promise<ProjectInfo[]> => []),
		listSessions: vi.fn(async (): Promise<SessionHistoryInfo[]> => []),
		renameSession: vi.fn(async () => {}),
		deleteSessionArtifacts: vi.fn(async () => {}),
	};
}
