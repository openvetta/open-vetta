import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Api, Model } from "@vetta/ai";
import { RuntimeAgentRuntime } from "@vetta/runtime-core";
import { type RuntimeSnapshotLease, resolveModelCallFrame } from "@vetta/runtime-core/kernel";
import { afterEach, describe, expect, it } from "vitest";
import { parseCodingAgentRuntimeSessionConfiguration } from "../../src/composition/contracts/runtime-session-options.js";
import { publishCodingAgentExecutionRuntimeDefinition } from "../../src/composition/index.js";
import { ALL_SCENARIOS, type ConversationScenario, shouldEnableCodingAgentSwarm } from "../../src/profiles/index.js";
import type { SwarmSessionSettings } from "../../src/public-api/profile.js";
import { createCodingAgentRuntimeComposition } from "../fixtures/conversation-persistence.js";

const SWARM: SwarmSessionSettings = {
	maxActiveWorkers: 5,
	maxWorkersPerSwarm: 16,
	costPauseLimit: null,
	dangerousCommandFlags: ["--dangerously-skip-permissions", "--yolo"],
};

describe("shouldEnableCodingAgentSwarm", () => {
	it("opens the swarm only for desktop conversations and projects with the experiment on", () => {
		const enabled = ALL_SCENARIOS.filter((scenario) => shouldEnableCodingAgentSwarm(scenario, SWARM));
		expect(enabled).toEqual(["conversation", "project"]);
		expect(ALL_SCENARIOS.some((scenario) => shouldEnableCodingAgentSwarm(scenario, undefined))).toBe(false);
	});
});

describe("swarm session option", () => {
	it("accepts the host's settings and rejects a malformed one", () => {
		expect(parseCodingAgentRuntimeSessionConfiguration({ swarm: SWARM }).swarm).toEqual(SWARM);
		expect(parseCodingAgentRuntimeSessionConfiguration({ swarm: { ...SWARM, costPauseLimit: 12.5 } }).swarm).toEqual({
			...SWARM,
			costPauseLimit: 12.5,
		});
		for (const swarm of [
			true,
			{ ...SWARM, maxActiveWorkers: 0 },
			{ ...SWARM, maxWorkersPerSwarm: 2.5 },
			{ ...SWARM, costPauseLimit: 0 },
			{ ...SWARM, dangerousCommandFlags: [1] },
		]) {
			expect(() => parseCodingAgentRuntimeSessionConfiguration({ swarm })).toThrow(/field swarm/);
		}
	});
});

describe("dispatch_workflows under the swarm experiment", () => {
	const cleanups: (() => Promise<void>)[] = [];
	afterEach(async () => {
		for (const cleanup of cleanups.splice(0).reverse()) await cleanup();
	});

	async function modelToolNames(
		scenario: ConversationScenario,
		swarm: SwarmSessionSettings | undefined,
		deniedToolNames?: readonly string[],
	) {
		const directory = await mkdtemp(join(tmpdir(), "swarm-session-options-"));
		await writeFile(join(directory, ".git"), "");
		const runtime = new RuntimeAgentRuntime();
		publishCodingAgentExecutionRuntimeDefinition(runtime);
		const composition = await createCodingAgentRuntimeComposition({
			cwd: directory,
			agentDir: join(directory, "agent"),
			conversationDir: join(directory, "conversations"),
			hookConfigLayers: [],
			scenario,
			enableSubagents: true,
			agentRuntime: { runtime },
			initialModel: MODEL,
			initialThinkingLevel: "off",
			activation: { mode: "explicit", toolNames: ["spawn_agent", "dispatch_workflows", "wait_agent"] },
			modelRegistry: {
				refresh() {},
				getAvailable: () => [MODEL],
				find: () => MODEL,
				getApiKey: async () => "test-key",
				setServerToken() {},
				loadRemoteModels: async () => undefined,
			},
		});
		const leases: RuntimeSnapshotLease[] = [];
		cleanups.push(async () => {
			for (const lease of leases) await lease.release();
			await composition.dispose();
			await runtime.close();
			await rm(directory, { recursive: true, force: true });
		});
		await composition.createSession({ sessionId: "session", includeAgentSkills: false, swarm, deniedToolNames });
		const lease = await runtime
			.requireSession("session")
			.acquire({ sessionId: "session", operationId: "turn", reason: "turn", signal: new AbortController().signal });
		leases.push(lease);
		const frame = await resolveModelCallFrame(lease.snapshot, {
			sessionId: "session",
			turnId: "turn",
			signal: new AbortController().signal,
			modelBinding: lease.modelBinding,
		});
		return [...frame.tools.keys()];
	}

	it("hides dispatch_workflows from a conversation opened with the experiment on and keeps spawn_agent", async () => {
		const names = await modelToolNames("conversation", SWARM);
		expect(names).toContain("spawn_agent");
		expect(names).toContain("wait_agent");
		expect(names).not.toContain("dispatch_workflows");
	});

	it("keeps dispatch_workflows when the experiment is off", async () => {
		expect(await modelToolNames("project", undefined)).toContain("dispatch_workflows");
	});

	it("leaves the CLI unchanged even when settings reach it", async () => {
		expect(await modelToolNames("cli", SWARM)).toContain("dispatch_workflows");
	});

	it("never offers a denied tool, whatever the activation enables", async () => {
		const names = await modelToolNames("project", undefined, ["wait_agent"]);
		expect(names).toContain("spawn_agent");
		expect(names).not.toContain("wait_agent");
		expect(() => parseCodingAgentRuntimeSessionConfiguration({ deniedToolNames: [1] })).toThrow(/deniedToolNames/);
	});
});

const MODEL: Model<Api> = {
	id: "first",
	name: "First",
	provider: "test",
	api: "openai-responses",
	baseUrl: "https://example.test",
	reasoning: false,
	input: ["text"],
	cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
	contextWindow: 8000,
	maxTokens: 1000,
};
