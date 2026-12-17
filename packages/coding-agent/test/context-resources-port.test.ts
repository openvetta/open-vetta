import path from "node:path";
import { describe, expect, it, vi } from "vitest";
import type { ResourceAccessPort } from "../src/resources/contracts/resource-access.js";
import {
	discoverPromptFile,
	loadProjectContextFiles,
	resolvePromptInput,
} from "../src/resources/runtime/context-resources.js";

function createMemoryResourceAccess(
	entries: Readonly<Record<string, string>>,
	readFailures: ReadonlySet<string> = new Set(),
): ResourceAccessPort {
	const files = new Map(Object.entries(entries));
	return {
		files: {
			async stat(resourcePath) {
				if (files.has(resourcePath))
					return { kind: "file", modifiedAtMs: 0, size: files.get(resourcePath)!.length };
				const prefix = resourcePath.endsWith("/") ? resourcePath : `${resourcePath}/`;
				return [...files].some(([candidate]) => candidate.startsWith(prefix))
					? { kind: "directory", modifiedAtMs: 0, size: 0 }
					: undefined;
			},
			async readText(resourcePath) {
				if (readFailures.has(resourcePath)) throw new Error("unreadable");
				const content = files.get(resourcePath);
				if (content === undefined) throw new Error("missing");
				return content;
			},
			async readDirectory() {
				return [];
			},
			async realPath(resourcePath) {
				return resourcePath;
			},
		},
		paths: {
			separator: path.posix.sep,
			homeDirectory: () => "/home/test",
			basename: path.posix.basename,
			dirname: path.posix.dirname,
			isAbsolute: path.posix.isAbsolute,
			join: path.posix.join,
			relative: path.posix.relative,
			resolve: path.posix.resolve,
		},
	};
}

describe("context resources host port", () => {
	it("loads both instruction files from global and project directories, with local AGENTS.md last", async () => {
		const access = createMemoryResourceAccess({
			"/agent/AGENTS.md": "global agents",
			"/agent/CLAUDE.md": "global claude",
			"/workspace/CLAUDE.md": "workspace claude",
			"/workspace/project/AGENTS.md": "project agents",
			"/workspace/project/CLAUDE.md": "project claude",
		});

		await expect(loadProjectContextFiles(access, "/workspace/project", "/agent")).resolves.toEqual([
			{ path: "/agent/CLAUDE.md", content: "global claude" },
			{ path: "/agent/AGENTS.md", content: "global agents" },
			{ path: "/workspace/CLAUDE.md", content: "workspace claude" },
			{ path: "/workspace/project/CLAUDE.md", content: "project claude" },
			{ path: "/workspace/project/AGENTS.md", content: "project agents" },
		]);
	});

	it("skips the enclosing checkout's instruction files for a worktree kept inside its repository", async () => {
		const access = createMemoryResourceAccess({
			"/workspace/AGENTS.md": "workspace agents",
			"/workspace/repo/.git/HEAD": "ref: refs/heads/main",
			"/workspace/repo/AGENTS.md": "main checkout agents",
			"/workspace/repo/CLAUDE.md": "main checkout claude",
			"/workspace/repo/.vetta/worktrees/feature/AGENTS.md": "worktree agents",
			"/workspace/repo/.vetta/worktrees/feature/app/CLAUDE.md": "worktree app claude",
		});

		await expect(
			loadProjectContextFiles(access, "/workspace/repo/.vetta/worktrees/feature/app", "/agent"),
		).resolves.toEqual([
			{ path: "/workspace/AGENTS.md", content: "workspace agents" },
			{ path: "/workspace/repo/.vetta/worktrees/feature/AGENTS.md", content: "worktree agents" },
			{ path: "/workspace/repo/.vetta/worktrees/feature/app/CLAUDE.md", content: "worktree app claude" },
		]);
		await expect(loadProjectContextFiles(access, "/workspace/repo", "/agent")).resolves.toEqual([
			{ path: "/workspace/AGENTS.md", content: "workspace agents" },
			{ path: "/workspace/repo/CLAUDE.md", content: "main checkout claude" },
			{ path: "/workspace/repo/AGENTS.md", content: "main checkout agents" },
		]);
	});

	it("keeps the home folder's instruction files for a worktree in ~/.vetta/worktrees", async () => {
		const access = createMemoryResourceAccess({
			"/home/test/AGENTS.md": "home agents",
			"/home/test/.vetta/worktrees/repo-1a2b/feature/AGENTS.md": "worktree agents",
		});

		await expect(
			loadProjectContextFiles(access, "/home/test/.vetta/worktrees/repo-1a2b/feature", "/agent"),
		).resolves.toEqual([
			{ path: "/home/test/AGENTS.md", content: "home agents" },
			{ path: "/home/test/.vetta/worktrees/repo-1a2b/feature/AGENTS.md", content: "worktree agents" },
		]);
	});

	it("loads CLAUDE.md alone and continues after an unreadable instruction file", async () => {
		const agentsPath = "/workspace/AGENTS.md";
		const access = createMemoryResourceAccess(
			{ [agentsPath]: "unavailable", "/workspace/CLAUDE.md": "usable" },
			new Set([agentsPath]),
		);
		const error = vi.spyOn(console, "error").mockImplementation(() => {});
		try {
			await expect(loadProjectContextFiles(access, "/workspace", "/agent")).resolves.toEqual([
				{ path: "/workspace/CLAUDE.md", content: "usable" },
			]);
			expect(error).toHaveBeenCalledOnce();
		} finally {
			error.mockRestore();
		}
	});

	it("prefers the project prompt and resolves file or literal input through the port", async () => {
		const access = createMemoryResourceAccess({
			"/agent/SYSTEM.md": "global prompt",
			"/workspace/.vetta/SYSTEM.md": "project prompt",
		});

		await expect(discoverPromptFile(access, "/workspace", "/agent", "SYSTEM.md")).resolves.toBe(
			"/workspace/.vetta/SYSTEM.md",
		);
		await expect(resolvePromptInput(access, "/workspace/.vetta/SYSTEM.md", "system prompt")).resolves.toBe(
			"project prompt",
		);
		await expect(resolvePromptInput(access, "literal prompt", "system prompt")).resolves.toBe("literal prompt");
	});

	it("preserves the input path when an existing prompt file cannot be read", async () => {
		const promptPath = "/workspace/.vetta/SYSTEM.md";
		const access = createMemoryResourceAccess({ [promptPath]: "unavailable" }, new Set([promptPath]));
		const error = vi.spyOn(console, "error").mockImplementation(() => {});
		try {
			await expect(resolvePromptInput(access, promptPath, "system prompt")).resolves.toBe(promptPath);
			expect(error).toHaveBeenCalledOnce();
		} finally {
			error.mockRestore();
		}
	});

	it("propagates cancellation instead of treating it as a recoverable read failure", async () => {
		const promptPath = "/workspace/.vetta/SYSTEM.md";
		const access = createMemoryResourceAccess({ [promptPath]: "unavailable" }, new Set([promptPath]));
		const controller = new AbortController();
		controller.abort();

		await expect(resolvePromptInput(access, promptPath, "system prompt", controller.signal)).rejects.toMatchObject({
			name: "AbortError",
		});
	});
});
