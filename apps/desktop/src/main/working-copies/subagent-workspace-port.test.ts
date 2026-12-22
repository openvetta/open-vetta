import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdtemp, readFile, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { WorkingCopyService } from "@vetta/runtime-node/working-copy";
import { afterEach, describe, expect, it } from "vitest";
import { createSubagentWorkspacePort } from "./subagent-workspace-port.js";

const temps: string[] = [];

async function tempDir(name: string): Promise<string> {
	const dir = await realpath(await mkdtemp(join(tmpdir(), `vetta-subagent-workspace-${name}-`)));
	temps.push(dir);
	return dir;
}

async function repository(): Promise<string> {
	const dir = await tempDir("repo");
	const env = {
		...process.env,
		GIT_AUTHOR_NAME: "T",
		GIT_AUTHOR_EMAIL: "t@t",
		GIT_COMMITTER_NAME: "T",
		GIT_COMMITTER_EMAIL: "t@t",
	};
	execFileSync("git", ["init", "-q"], { cwd: dir });
	await writeFile(join(dir, "a.txt"), "committed\n");
	execFileSync("git", ["add", "-A"], { cwd: dir });
	execFileSync("git", ["commit", "-q", "-m", "seed"], { cwd: dir, env });
	await writeFile(join(dir, "a.txt"), "uncommitted\n");
	return dir;
}

afterEach(async () => {
	await Promise.all(temps.splice(0).map((dir) => rm(dir, { recursive: true, force: true })));
});

describe("subagent workspace port", () => {
	it("runs an isolated subagent in its own working copy, kept across resumes", async () => {
		const parentCwd = await repository();
		const copies = new WorkingCopyService({ root: await tempDir("root"), resolveGit: async () => "git" });
		const port = createSubagentWorkspacePort(copies);
		const request = {
			parentCwd,
			childId: "child-1",
			taskName: "fix",
			policy: { mode: "isolated", fallback: "error" },
		} as const;

		const lease = await port.acquire(request);

		expect(lease.mode).toBe("isolated");
		expect(lease.cwd).not.toBe(parentCwd);
		expect(await readFile(join(lease.cwd, "a.txt"), "utf8")).toBe("uncommitted\n");
		await writeFile(join(lease.cwd, "a.txt"), "worker\n");
		await lease.release();
		expect(await readFile(join(parentCwd, "a.txt"), "utf8")).toBe("uncommitted\n");

		const resumed = await port.acquire(request);
		expect(resumed.cwd).toBe(lease.cwd);
		expect(await readFile(join(resumed.cwd, "a.txt"), "utf8")).toBe("worker\n");
	});

	it("shares the directory only when the type allows it, never silently", async () => {
		const parentCwd = await tempDir("plain");
		const copies = new WorkingCopyService({
			root: await tempDir("root"),
			resolveGit: async () => "git",
			platform: "win32",
		});
		const port = createSubagentWorkspacePort(copies);
		const base = { parentCwd, childId: "child-1", taskName: "fix" };

		await expect(port.acquire({ ...base, policy: { mode: "isolated", fallback: "error" } })).rejects.toThrow(
			/no-cheap-clone/,
		);
		expect(await port.acquire({ ...base, policy: { mode: "isolated", fallback: "shared" } })).toMatchObject({
			cwd: parentCwd,
			mode: "shared",
		});
	});

	it("refuses to resume a subagent whose copy was discarded", async () => {
		const parentCwd = await repository();
		const copies = new WorkingCopyService({ root: await tempDir("root"), resolveGit: async () => "git" });
		const port = createSubagentWorkspacePort(copies);
		const request = {
			parentCwd,
			childId: "child-1",
			taskName: "fix",
			policy: { mode: "isolated", fallback: "shared" },
		} as const;
		const lease = await port.acquire(request);
		await copies.discard("child-1");

		await expect(port.acquire(request)).rejects.toThrow(/discarded/);
		expect(existsSync(lease.cwd)).toBe(false);
	});
});
