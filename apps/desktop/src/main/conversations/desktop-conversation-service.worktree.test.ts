import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { VETTA_HOME_ENV } from "@vetta/action-rpc";
import { codingAgentSessionShardPath } from "@vetta/coding-agent/bootstrap";
import type { RuntimeHost } from "@vetta/runtime-core";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { rememberWorktreeSession, resetWorktreeStateCache } from "../worktrees/worktree-state.js";
import { DesktopConversationService } from "./desktop-conversation-service.js";

vi.mock("../logger.js", () => ({
	getAppLogger: () => ({
		debug: () => undefined,
		error: () => undefined,
		info: () => undefined,
		warn: () => undefined,
	}),
}));

vi.mock("../app-monitor/app-monitor-service.js", () => ({
	monitorRuntimeSession: () => undefined,
}));

vi.mock("../ipc/fs.js", () => ({
	allowProjectRoot: () => undefined,
	DEFAULT_CONVERSATION_CWD: "C:/vetta/conversation",
	DEFAULT_CONVERSATION_SESSION_DIR: "C:/vetta/conversation/.vetta/sessions",
	DEFAULT_IM_CONVERSATION_CWD: "C:/vetta/im",
	DEFAULT_IM_CONVERSATION_SESSION_DIR: "C:/vetta/im/.vetta/sessions",
	KB_PROCESSING_CWD: "C:/vetta/knowledge",
	KB_PROCESSING_SESSION_DIR: "C:/vetta/knowledge/.vetta/sessions",
	readDesktopConfig: async () => ({
		defaultAgentMode: "work",
		defaultExecutionMode: "sandbox",
		experimental: {},
	}),
}));

vi.mock("../plugins/plugin-catalog.js", () => ({
	pluginAgentContributionService: {
		buildRuntimeConfig: () => undefined,
	},
}));

vi.mock("../runtime.js", () => ({
	getSharedRuntime: () => {
		throw new Error("Unexpected shared runtime access in unit test");
	},
}));

vi.mock("../sandbox/capability.js", () => ({
	assertSandboxAvailableForMode: async () => undefined,
}));

/**
 * 会话记录按运行目录分片存放，worktree 会话（ADR-0172）的记录在 worktree 那一片；
 * 侧边栏按项目列会话，项目的列表必须把它名下 worktree 的会话也带上。
 */

let scratch = "";
let previousHome: string | undefined;

beforeEach(async () => {
	scratch = await mkdtemp(join(tmpdir(), "vetta-worktree-list-"));
	previousHome = process.env[VETTA_HOME_ENV];
	process.env[VETTA_HOME_ENV] = join(scratch, "home");
	resetWorktreeStateCache();
});

afterEach(async () => {
	if (previousHome === undefined) delete process.env[VETTA_HOME_ENV];
	else process.env[VETTA_HOME_ENV] = previousHome;
	resetWorktreeStateCache();
	await rm(scratch, { recursive: true, force: true });
});

describe("listing a project's sessions", () => {
	it("includes the sessions that ran in the project's worktrees, newest first", async () => {
		const project = join(scratch, "widgets");
		const worktree = join(scratch, "home", "worktrees", "widgets-1", "vetta-fix-login");
		const elsewhere = join(scratch, "home", "worktrees", "other-1", "vetta-x");
		rememberWorktreeSession(worktree, project);
		rememberWorktreeSession(elsewhere, join(scratch, "other"));
		const shards: Record<
			string,
			{ id: string; path: string; cwd: string; firstMessage: string; modifiedAt: number }[]
		> = {
			[project]: [{ id: "here", path: "/s/here", cwd: project, firstMessage: "here", modifiedAt: 1 }],
			[worktree]: [{ id: "wt", path: "/s/wt", cwd: worktree, firstMessage: "fix login", modifiedAt: 2 }],
			[elsewhere]: [{ id: "other", path: "/s/other", cwd: elsewhere, firstMessage: "other", modifiedAt: 3 }],
		};
		// 和真的会话目录表一样：只认得启动时登记的项目；别的目录要显式给出分片才列得出来。
		const runtime = {
			listSessions: async (cwd: string, sessionDir?: string) =>
				sessionDir === undefined
					? cwd === project
						? shards[project]
						: []
					: sessionDir === codingAgentSessionShardPath(cwd)
						? (shards[cwd] ?? [])
						: [],
			resolveSessionAccess: async () => ({ readHistory: true, resume: true, rename: true, delete: true }),
		} as unknown as RuntimeHost;

		const listed = await new DesktopConversationService(runtime).listSessions(project);

		expect(listed.map((session) => session.id)).toEqual(["wt", "here"]);
	});
});
