import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { PluginCommandApi } from "@vetta-org/plugin-sdk";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { parseStatus } from "../src/git/parseStatus";
import { MAX_UNTRACKED_FILES, statusPorcelain } from "../src/git/run";
import { setGitCommand } from "../src/git/runtime";

const PREFIX = join(tmpdir(), "vetta-git-status-");

let scratch: string;

function runGit(cwd: string, ...args: string[]): string {
	return execFileSync("git", args, { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
}

function initRepo(dir: string): void {
	mkdirSync(dir, { recursive: true });
	runGit(dir, "init", "-b", "main");
	runGit(dir, "config", "user.name", "Fixture");
	runGit(dir, "config", "user.email", "fixture@example.com");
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
	initRepo(scratch);
	setGitCommand(fixtureCommand(scratch));
});

afterEach(() => {
	if (scratch.startsWith(realpathSync(tmpdir()))) {
		rmSync(scratch, { recursive: true, force: true });
	}
});

describe("statusPorcelain untracked files", () => {
	it("lists untracked files one by one while under the cap", async () => {
		mkdirSync(join(scratch, "docs"));
		writeFileSync(join(scratch, "docs", "a.md"), "a\n");
		writeFileSync(join(scratch, "docs", "b.md"), "b\n");

		const groups = parseStatus(await statusPorcelain(scratch));

		expect(groups.unstaged).toEqual([
			{ path: "docs/a.md", code: "U" },
			{ path: "docs/b.md", code: "U" },
		]);
	});

	it("collapses untracked directories past the cap instead of listing tens of thousands of files", async () => {
		const seen: string[][] = [];
		const base = fixtureCommand(scratch);
		setGitCommand({
			...base,
			run: async (file, args, options) => {
				seen.push(args ?? []);
				return base.run(file, args, options);
			},
		});
		const deps = join(scratch, "deps");
		mkdirSync(deps);
		for (let i = 0; i <= MAX_UNTRACKED_FILES; i++) {
			writeFileSync(join(deps, `f${i}.txt`), "x\n");
		}

		const groups = parseStatus(await statusPorcelain(scratch));

		expect(groups.unstaged).toEqual([{ path: "deps/", code: "U" }]);
		expect(seen.some((args) => args.includes("--untracked-files=all"))).toBe(true);
		expect(seen.some((args) => args.includes("--untracked-files=normal"))).toBe(true);
	});

	it("falls back to collapsed directories when the full listing exceeds the host output cap", async () => {
		const seen: string[][] = [];
		setGitCommand({
			appIcon: async () => null,
			spawn: async () => {
				throw new Error("not used");
			},
			run: async (_file, args = []) => {
				seen.push(args);
				if (args.includes("--untracked-files=all")) {
					throw new Error("Command output exceeded 10485760 bytes: git");
				}
				return { exitCode: 0, stdout: "? deps/\0", stderr: "" };
			},
		});

		expect(await statusPorcelain("/repo")).toBe("? deps/\0");
		expect(seen.some((args) => args.includes("--untracked-files=normal"))).toBe(true);
	});
});
