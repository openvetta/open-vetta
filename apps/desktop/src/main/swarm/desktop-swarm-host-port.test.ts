import { execFileSync } from "node:child_process";
import { mkdtemp, readFile, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { SessionEvent } from "@vetta/runtime-core";
import { WorkingCopyService } from "@vetta/runtime-node/working-copy";
import { afterEach, describe, expect, it } from "vitest";
import type { AgentProfile } from "../../shared/agent-profiles.js";
import type { ResolvedAgentProfile } from "../agent-profiles/agent-profile-resolution.js";
import { BrowserSessionRegistry } from "../browser-automation/browser-session-registry.js";
import { createDesktopSwarmHostPort } from "./desktop-swarm-host-port.js";

const IDENTITY = {
	GIT_AUTHOR_NAME: "Test",
	GIT_AUTHOR_EMAIL: "test@localhost",
	GIT_COMMITTER_NAME: "Test",
	GIT_COMMITTER_EMAIL: "test@localhost",
};

const temps: string[] = [];

async function tempDir(name: string): Promise<string> {
	const dir = await realpath(await mkdtemp(join(tmpdir(), `vetta-swarm-host-${name}-`)));
	temps.push(dir);
	return dir;
}

function git(cwd: string, ...args: string[]): string {
	return execFileSync("git", args, { cwd, env: { ...process.env, ...IDENTITY }, encoding: "utf8" });
}

async function createHost(profiles: Readonly<Record<string, ResolvedAgentProfile>> = {}) {
	const workingCopies = new WorkingCopyService({ root: await tempDir("copies"), resolveGit: async () => "git" });
	const registry = new BrowserSessionRegistry();
	const reportedSessions: unknown[] = [];
	const reportWorkerSession = (session: unknown) => {
		reportedSessions.push(session);
		return () => undefined;
	};
	return {
		host: createDesktopSwarmHostPort({
			workingCopies,
			reportWorkerSession,
			browserProfileLeases: () => registry,
			resolveAgentProfile: async (id) => profiles[id],
		}),
		reportedSessions,
	};
}

function resolvedProfile(
	id: string,
	overrides: ResolvedAgentProfile["agentConfiguration"]["overrides"],
): ResolvedAgentProfile {
	return {
		profile: { id, name: `Profile ${id}` } as AgentProfile,
		systemPrompt: `You are ${id}.`,
		agentConfiguration: { template: null, overrides },
	};
}

afterEach(async () => {
	await Promise.all(temps.splice(0).map((dir) => rm(dir, { recursive: true, force: true })));
});

describe("desktop swarm host port", () => {
	it("hands a worker the profile's persona and its skill and MCP choices, or nothing for an unknown id", async () => {
		const { host } = await createHost({
			picked: resolvedProfile("picked", { skills: ["review"], mcpServers: ["docs"], plugins: ["ui-kit"] }),
			everything: resolvedProfile("everything", {}),
		});

		expect(await host.resolveAgentProfile("picked")).toEqual({
			name: "Profile picked",
			systemPrompt: "You are picked.",
			skills: ["review"],
			mcpServers: ["docs"],
		});
		expect(await host.resolveAgentProfile("everything")).toMatchObject({ skills: null, mcpServers: null });
		expect(await host.resolveAgentProfile("ghost")).toBeUndefined();
	});

	it("gives a worker its own copy of a repository and lands its change in the coordinator's directory", async () => {
		const repo = await tempDir("repo");
		git(repo, "init", "-q", "-b", "main");
		await writeFile(join(repo, "a.txt"), "one\n");
		git(repo, "add", "-A");
		git(repo, "commit", "-q", "-m", "seed");
		const { host } = await createHost();

		const workspace = await host.workingCopies.open({ workerId: "worker-1", coordinatorCwd: repo });
		if (workspace.kind !== "copy") throw new Error(`expected a copy, got ${workspace.reason}`);
		expect(workspace.copyKind).toBe("git-worktree");
		expect(workspace.cwd).not.toBe(repo);
		expect(await host.workingCopies.open({ workerId: "worker-1", coordinatorCwd: repo })).toEqual(workspace);

		const clean = (await host.workingCopies.measure("worker-1")).hash;
		await writeFile(join(workspace.cwd, "a.txt"), "one\ntwo\n");
		expect((await host.workingCopies.measure("worker-1")).hash).not.toBe(clean);
		const landed = await host.workingCopies.land("worker-1");
		expect(landed).toMatchObject({ status: "landed", files: ["a.txt"] });
		expect(await readFile(join(repo, "a.txt"), "utf8")).toBe("one\ntwo\n");
		expect((await host.workingCopies.measure("worker-1")).hash).toBe(clean);

		await host.workingCopies.discard("worker-1");
		await expect(host.workingCopies.open({ workerId: "worker-1", coordinatorCwd: repo })).rejects.toThrow(
			/was discarded/,
		);
		expect(await host.workingCopies.restore("worker-1")).toMatchObject({ kind: "copy", cwd: workspace.cwd });
	});

	it("falls back to write claims where no copy can be made", async () => {
		const repo = await tempDir("unborn");
		git(repo, "init", "-q", "-b", "main");
		const { host } = await createHost();

		expect(await host.workingCopies.open({ workerId: "worker-2", coordinatorCwd: repo })).toEqual({
			kind: "claims",
			reason: "unborn-repository",
		});
	});

	it("hands browser profile leases out one at a time and shows who is waiting", async () => {
		const { host } = await createHost();
		const profile = { namespace: "browser", profileId: "work" };
		const first = await host.acquireBrowserProfileLease({ ...profile, holder: "ada" });
		let granted = false;
		const second = host.acquireBrowserProfileLease({ ...profile, holder: "bo" }).then((lease) => {
			granted = true;
			return lease;
		});
		await new Promise((resolve) => setTimeout(resolve, 0));
		expect(granted).toBe(false);
		expect(host.listBrowserProfileWaits()).toEqual([expect.objectContaining({ ...profile, holder: "bo" })]);

		first.release();
		(await second).release();
		expect(host.listBrowserProfileWaits()).toEqual([]);
	});

	it("passes worker sessions to the usage monitor with their coordinator", async () => {
		const { host, reportedSessions } = await createHost();
		const session = {
			coordinatorSessionId: "coordinator",
			workerSessionId: "worker-1",
			subscribe: (_listener: (event: SessionEvent) => void) => () => undefined,
		};
		host.reportWorkerSession(session);
		expect(reportedSessions).toEqual([session]);
	});
});
