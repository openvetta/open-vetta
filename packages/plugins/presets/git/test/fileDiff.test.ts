import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import type { PluginCommandApi } from "@vetta-org/plugin-sdk";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { parseStatus } from "../src/git/parseStatus";
import { fileDiff, statusPorcelain } from "../src/git/run";
import { setGitCommand } from "../src/git/runtime";

const PREFIX = join(tmpdir(), "vetta-git-file-diff-");
const REPO_ROOT = resolve(__dirname, "../../../../..");

let scratch: string;

function runGit(cwd: string, ...args: string[]): string {
	return execFileSync("git", args, { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
}

function initRepo(dir: string): void {
	mkdirSync(dir, { recursive: true });
	runGit(dir, "init", "-b", "main");
	runGit(dir, "config", "user.name", "Fixture");
	runGit(dir, "config", "user.email", "fixture@example.com");
	runGit(dir, "config", "core.hooksPath", join(dir, "no-hooks"));
	runGit(dir, "config", "commit.gpgsign", "false");
	runGit(dir, "config", "core.autocrlf", "false");
}

function fixtureCommand(allowedRoot: string): PluginCommandApi {
	return {
		appIcon: async () => null,
		spawn: async () => {
			throw new Error("not used");
		},
		run: async (_file, args = [], options) => {
			const cwd = options?.cwd ?? allowedRoot;
			if (!cwd.startsWith(allowedRoot)) throw new Error(`Fixture command escaped temp dir: ${cwd}`);
			try {
				const stdout = execFileSync("git", args, {
					cwd,
					encoding: "utf8",
					env: { ...process.env, ...options?.env },
					stdio: ["ignore", "pipe", "pipe"],
				});
				return { exitCode: 0, stdout, stderr: "" };
			} catch (error) {
				const failed = error as { status?: number; stdout?: string; stderr?: string };
				return { exitCode: failed.status ?? 1, stdout: failed.stdout ?? "", stderr: failed.stderr ?? "" };
			}
		},
	};
}

beforeEach(() => {
	scratch = realpathSync(mkdtempSync(PREFIX));
	setGitCommand(fixtureCommand(scratch));
});

afterEach(() => {
	if (scratch.startsWith(realpathSync(tmpdir()))) {
		rmSync(scratch, { recursive: true, force: true });
	}
});

describe("fileDiff for untracked directory symlinks", () => {
	it("shows symlink mode and target for an untracked directory symlink in a linked worktree", async () => {
		const main = join(scratch, "main");
		const wt = join(scratch, "wt");
		initRepo(main);
		writeFileSync(join(main, ".gitignore"), "node_modules/\n");
		writeFileSync(join(main, "index.ts"), "export const x = 1;\n");
		mkdirSync(join(main, "node_modules", "pkg"), { recursive: true });
		runGit(main, "add", ".");
		runGit(main, "commit", "-m", "initial");
		runGit(main, "worktree", "add", "-b", "feature", wt);

		const target = join(main, "node_modules");
		symlinkSync(target, join(wt, "node_modules"));

		const patch = await fileDiff(wt, { path: "node_modules", code: "U" }, "unstaged");
		expect(patch).toContain("new file mode 120000");
		expect(patch).toContain(`+${target.replace(/\\/g, "/")}`);
		// Real worktree index must remain untouched.
		expect(runGit(wt, "diff", "--cached", "--name-only")).toBe("");
	});

	it("shows symlink target even in a repository with an unborn HEAD", async () => {
		const repo = join(scratch, "empty-repo");
		const externalDir = join(scratch, "shared-deps");
		initRepo(repo);
		mkdirSync(externalDir, { recursive: true });
		symlinkSync(externalDir, join(repo, "deps-link"));

		const patch = await fileDiff(repo, { path: "deps-link", code: "U" }, "unstaged");
		expect(patch).toContain("new file mode 120000");
		expect(patch).toContain(`+${externalDir.replace(/\\/g, "/")}`);
		expect(runGit(repo, "ls-files")).toBe("");
	});

	it("keeps empty regular untracked files returning their normal new-file header", async () => {
		const repo = join(scratch, "regular-empty");
		initRepo(repo);
		writeFileSync(join(repo, "empty.txt"), "");

		const patch = await fileDiff(repo, { path: "empty.txt", code: "U" }, "unstaged");
		expect(patch).toContain("new file mode 100644");
	});

	it("ignores symlinked root and workspace node_modules under the repository .gitignore", async () => {
		const main = join(scratch, "vetta-main");
		const wt = join(scratch, "vetta-wt");
		initRepo(main);
		writeFileSync(join(main, ".gitignore"), readFileSync(join(REPO_ROOT, ".gitignore"), "utf8"));
		mkdirSync(join(main, "apps", "desktop"), { recursive: true });
		writeFileSync(join(main, "apps", "desktop", "package.json"), "{}\n");
		mkdirSync(join(main, "node_modules", "pkg"), { recursive: true });
		mkdirSync(join(main, "apps", "desktop", "node_modules", "pkg"), { recursive: true });
		runGit(main, "add", ".");
		runGit(main, "commit", "-m", "initial");
		runGit(main, "worktree", "add", "-b", "wt-branch", wt);

		symlinkSync(join(main, "node_modules"), join(wt, "node_modules"));
		symlinkSync(join(main, "apps", "desktop", "node_modules"), join(wt, "apps", "desktop", "node_modules"));

		const raw = await statusPorcelain(wt);
		const groups = parseStatus(raw);
		expect(groups.unstaged).toEqual([]);
		expect(groups.staged).toEqual([]);
		expect(groups.conflict).toEqual([]);
	});
});
