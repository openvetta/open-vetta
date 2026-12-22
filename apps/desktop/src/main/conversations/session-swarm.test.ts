import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { parseCodingAgentRuntimeSessionConfiguration } from "@vetta/coding-agent/composition";
import { afterEach, describe, expect, it, vi } from "vitest";

/** 可变的 desktop-config 桩：模拟用户在设置页开关 Swarm、改上限。 */
const desktopConfig: {
	defaultExecutionMode: string;
	experimental: { swarm?: boolean };
	swarm?: Record<string, unknown>;
} = { defaultExecutionMode: "full-access", experimental: {} };

vi.mock("../logger.js", () => ({
	getAppLogger: () => ({
		debug: () => undefined,
		error: () => undefined,
		info: () => undefined,
		warn: () => undefined,
	}),
}));
vi.mock("../ipc/fs.js", () => ({
	allowProjectRoot: () => undefined,
	readDesktopConfig: async () => desktopConfig,
}));
vi.mock("../plugins/plugin-catalog.js", () => ({
	pluginAgentContributionService: { buildRuntimeConfig: () => undefined },
}));

import { resolveDesktopSessionConfig } from "./resolve-session-config.js";
import { readSessionSwarm, recordSessionSwarm } from "./session-swarm-store.js";

const roots: string[] = [];

async function createRoot(): Promise<string> {
	const root = await mkdtemp(join(tmpdir(), "vetta-session-swarm-"));
	roots.push(root);
	return root;
}

async function createSessionFile(root: string, name: string): Promise<string> {
	const sessionPath = join(root, name);
	await writeFile(sessionPath, `${JSON.stringify({ type: "session", cwd: root })}\n`, "utf8");
	return sessionPath;
}

function sessionSwarm(resolved: Awaited<ReturnType<typeof resolveDesktopSessionConfig>>) {
	return parseCodingAgentRuntimeSessionConfiguration(resolved.config.agent?.sessionConfiguration).swarm;
}

afterEach(async () => {
	desktopConfig.experimental = {};
	delete desktopConfig.swarm;
	await Promise.all(roots.splice(0).map((root) => rm(root, { recursive: true, force: true })));
});

describe("Swarm 开关进会话选项", () => {
	it("没写过开关时缺省开启，新会话带上合同里的默认设置", async () => {
		const resolved = await resolveDesktopSessionConfig(
			{ cwd: await createRoot(), offerSwarm: true },
			"conversation",
			"interactive",
		);
		expect(resolved.swarm).toMatchObject({ maxActiveWorkers: 5, maxWorkersPerSwarm: 16 });
		expect(sessionSwarm(resolved)).toEqual(resolved.swarm);
	});

	it("用户关掉开关后，新会话不带蜂群设置", async () => {
		desktopConfig.experimental = { swarm: false };
		const resolved = await resolveDesktopSessionConfig(
			{ cwd: await createRoot(), offerSwarm: true },
			"conversation",
			"interactive",
		);
		expect(resolved.swarm).toBeUndefined();
		expect(sessionSwarm(resolved)).toBeUndefined();
	});

	it("用户为这次会话选了不使用蜂巢：开关开着也不带蜂群，之后恢复仍不带", async () => {
		const root = await createRoot();
		const resolved = await resolveDesktopSessionConfig(
			{ cwd: root, offerSwarm: true, withoutSwarm: true },
			"conversation",
			"interactive",
		);
		expect(resolved.swarm).toBeUndefined();
		expect(resolved.config).not.toHaveProperty("withoutSwarm");

		const sessionPath = await createSessionFile(root, "without.jsonl");
		const resumed = await resolveDesktopSessionConfig(
			{ cwd: root, sessionPath, offerSwarm: true },
			"conversation",
			"interactive",
		);
		expect(resumed.swarm).toBeUndefined();
	});

	it("开关打开后，新会话带上当前的上限、危险参数、沙箱内只读路径与工蜂默认模型", async () => {
		desktopConfig.experimental = { swarm: true };
		desktopConfig.swarm = {
			maxActiveWorkers: 3,
			maxWorkersPerSwarm: 99,
			sandboxReadOnlyPaths: ["~/.tool-login"],
			workerDefaultModel: "provider/fast",
		};
		const resolved = await resolveDesktopSessionConfig(
			{ cwd: await createRoot(), offerSwarm: true },
			"other",
			"interactive",
		);
		const expected = {
			maxActiveWorkers: 3,
			maxWorkersPerSwarm: 64,
			dangerousCommandFlags: ["--dangerously-skip-permissions", "--yolo"],
			sandboxReadOnlyPaths: ["~/.tool-login"],
			workerDefaultModel: "provider/fast",
		};
		expect(resolved.swarm).toEqual(expected);
		expect(sessionSwarm(resolved)).toEqual(expected);
		expect(resolved.config).not.toHaveProperty("offerSwarm");
	});

	it("不是用户对话的调用方（自动化、内部账本）开关打开也拿不到蜂群", async () => {
		desktopConfig.experimental = { swarm: true };
		const resolved = await resolveDesktopSessionConfig({ cwd: await createRoot() }, "other", "interactive");
		expect(resolved.swarm).toBeUndefined();
		expect(sessionSwarm(resolved)).toBeUndefined();
	});
});

describe("开关只对之后新建的会话生效", () => {
	it("开关关着时建的会话，打开开关后恢复仍没有蜂群", async () => {
		const root = await createRoot();
		desktopConfig.experimental = { swarm: false };
		const created = await resolveDesktopSessionConfig({ cwd: root, offerSwarm: true }, "conversation", "interactive");
		expect(created.swarm).toBeUndefined();
		const sessionPath = await createSessionFile(root, "before.jsonl");

		desktopConfig.experimental = { swarm: true };
		const resumed = await resolveDesktopSessionConfig(
			{ cwd: root, sessionPath, offerSwarm: true },
			"conversation",
			"interactive",
		);
		expect(resumed.swarm).toBeUndefined();
		expect(sessionSwarm(resumed)).toBeUndefined();

		const fresh = await resolveDesktopSessionConfig({ cwd: root, offerSwarm: true }, "conversation", "interactive");
		expect(fresh.swarm).toBeDefined();
	});

	it("开关开着时建的会话，关掉开关后恢复仍保留蜂群，上限按当前设置", async () => {
		const root = await createRoot();
		desktopConfig.experimental = { swarm: true };
		const created = await resolveDesktopSessionConfig({ cwd: root, offerSwarm: true }, "conversation", "interactive");
		expect(created.swarm).toBeDefined();
		const sessionPath = await createSessionFile(root, "during.jsonl");
		await recordSessionSwarm(sessionPath);

		desktopConfig.experimental = { swarm: false };
		desktopConfig.swarm = { maxActiveWorkers: 2 };
		const resumed = await resolveDesktopSessionConfig(
			{ cwd: root, sessionPath, offerSwarm: true },
			"conversation",
			"interactive",
		);
		expect(sessionSwarm(resumed)?.maxActiveWorkers).toBe(2);

		const fresh = await resolveDesktopSessionConfig({ cwd: root, offerSwarm: true }, "conversation", "interactive");
		expect(fresh.swarm).toBeUndefined();
	});

	it("同一目录里并发记录多个会话，互不覆盖", async () => {
		const root = await createRoot();
		const paths = await Promise.all(["a", "b", "c"].map((name) => createSessionFile(root, `${name}.jsonl`)));
		await Promise.all(paths.map((path) => recordSessionSwarm(path)));
		expect(await Promise.all(paths.map((path) => readSessionSwarm(path)))).toEqual([true, true, true]);
		expect(await readSessionSwarm(join(root, "other.jsonl"))).toBe(false);
	});
});
