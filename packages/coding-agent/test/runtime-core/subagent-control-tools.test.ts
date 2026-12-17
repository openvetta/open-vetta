import type { RuntimeToolDefinition } from "@vetta/runtime-core/kernel";
import type {
	SubagentCoordinatorPort,
	SubagentSnapshot,
	SubagentSpawnRequest,
	SubagentWaitResult,
} from "@vetta/runtime-subagents";
import { describe, expect, it, vi } from "vitest";
import {
	createFollowupTaskToolRegistration,
	createInterruptAgentToolRegistration,
	createListAgentsToolRegistration,
	createSendMessageToolRegistration,
	createSpawnAgentToolRegistration,
	createWaitAgentToolRegistration,
	renderSubagentTaskContract,
} from "../../src/composition/subagent/tools/index.js";
import type { CodingAgentSubagentSnapshot } from "../../src/runtime-contracts/index.js";

describe("subagent control runtime tools", () => {
	it("preserves the six tool names, scopes, categories, schemas and stable order", () => {
		const fixture = createCoordinatorFixture();
		const registrations = createRegistrations(fixture.port);

		expect(registrations.map(({ tool }) => tool.name)).toEqual([
			"spawn_agent",
			"wait_agent",
			"list_agents",
			"interrupt_agent",
			"send_message",
			"followup_task",
		]);
		expect(registrations.map(({ tool }) => tool.label)).toEqual(registrations.map(({ tool }) => tool.name));
		expect(registrations.map(({ modelOrder }) => modelOrder)).toEqual([2500, 2700, 2800, 2900, 3000, 3100]);
		for (const registration of registrations) {
			expect(registration.scopeUse).toEqual(["conversation", "project", "cli"]);
			expect(registration.category).toBe("agent-control");
			expect(registration.tool.description.length).toBeGreaterThan(20);
			expect(registration.tool.inputSchema).toMatchObject({ type: "object" });
			expect(registration.tool.modelOrder).toBe(registration.modelOrder);
		}
		expect(registrations[0].tool.inputSchema).toMatchObject({
			properties: { task: { type: "object" }, message: { type: "string" } },
		});
	});

	it("fails closed when the session has no coordinator", async () => {
		const registration = createSpawnAgentToolRegistration({
			getCoordinator: () => undefined,
		});

		await expect(
			execute(registration.tool, {
				task_name: "inspect",
				message: "inspect the runtime",
				agent_type: "explorer",
			}),
		).rejects.toThrow("Subagents are not enabled for this session.");
	});

	it("spawns through the coordinator port without changing results", async () => {
		const fixture = createCoordinatorFixture();
		const [spawn] = createRegistrations(fixture.port);
		const task = detailedTask("Inspect the runtime contracts.");

		const spawnResult = await execute(spawn.tool, {
			task_name: "inspect",
			task,
			agent_type: "explorer",
		});
		expect(fixture.spawn).toHaveBeenCalledWith({
			taskName: "inspect",
			originToolCallId: "tool-call-1",
			message: renderSubagentTaskContract(task),
			agentType: "explorer",
		});
		expect(spawnResult.content).toEqual([
			{
				type: "text",
				text: [
					"Spawned subagent child-1",
					"path: /root/inspect",
					"type: explorer",
					"status: running",
					"task_name: inspect",
					"Use wait_agent to join, or continue and handle <subagent_notification>.",
				].join("\n"),
			},
		]);
	});

	it("lists, interrupts, messages and follows up through the coordinator port", async () => {
		const fixture = createCoordinatorFixture();
		const registrations = createRegistrations(fixture.port);
		fixture.listed = [snapshot("inspect", "explorer", "running")];

		const listResult = await execute(registrations[2].tool, {});
		expect(listResult.content).toEqual([
			{
				type: "text",
				text: 'Registered types: explorer, general\nAgents:\n- /root/inspect id=child-1 type=explorer status=running task="task inspect"',
			},
		]);

		const interruptResult = await execute(registrations[3].tool, { target: "inspect" });
		expect(fixture.interrupt).toHaveBeenCalledWith("inspect");
		expect(interruptResult.content).toEqual([
			{ type: "text", text: "Subagent child-1 (/root/inspect) status=interrupted" },
		]);

		const messageResult = await execute(registrations[4].tool, {
			target: "inspect",
			message: "focus on contracts",
		});
		expect(fixture.sendMessage).toHaveBeenCalledWith("inspect", "focus on contracts");
		expect(messageResult.content).toEqual([{ type: "text", text: "Message queued for child-1 (/root/inspect)." }]);

		const followupResult = await execute(registrations[5].tool, {
			target: "inspect",
			message: "continue",
		});
		expect(fixture.followUp).toHaveBeenCalledWith("inspect", "continue");
		expect(followupResult.content).toEqual([
			{ type: "text", text: "Follow-up dispatched to child-1 (/root/inspect), status=running" },
		]);
	});

	it("preserves terminal result formatting", async () => {
		const fixture = createCoordinatorFixture();
		const wait = createRegistrations(fixture.port)[1];

		fixture.listed = [snapshot("inspect", "explorer", "running")];
		fixture.waitResult = {
			timedOut: false,
			agents: [{ ...snapshot("inspect", "explorer", "completed"), finalText: "done" }],
		};
		const terminalResult = await execute(wait.tool, { targets: ["inspect"], timeout_ms: 5_000 });
		expect(fixture.wait).toHaveBeenLastCalledWith({ targets: ["inspect"], timeoutMs: 5_000 });
		expect(terminalResult.content).toEqual([
			{
				type: "text",
				text: "wait_agent results:\n\nid=child-1 path=/root/inspect type=explorer status=completed \nsummary:\ndone",
			},
		]);
	});
});

function createRegistrations(port: SubagentCoordinatorPort) {
	const getCoordinator = () => port;
	return [
		createSpawnAgentToolRegistration({ getCoordinator, modelOrder: 2500 }),
		createWaitAgentToolRegistration({ getCoordinator, modelOrder: 2700 }),
		createListAgentsToolRegistration({ getCoordinator, modelOrder: 2800 }),
		createInterruptAgentToolRegistration({ getCoordinator, modelOrder: 2900 }),
		createSendMessageToolRegistration({ getCoordinator, modelOrder: 3000 }),
		createFollowupTaskToolRegistration({ getCoordinator, modelOrder: 3100 }),
	] as const;
}

function createCoordinatorFixture() {
	const spawn = vi.fn(async (request: SubagentSpawnRequest) =>
		snapshot(request.taskName, request.agentType, "running"),
	);
	const spawnMany = vi.fn((requests: readonly SubagentSpawnRequest[]) =>
		requests.map((request) => ({ ...snapshot(request.taskName, request.agentType, "queued"), id: "child-2" })),
	);
	const interrupt = vi.fn((target: string) => ({ ...snapshot(target, "explorer", "interrupted") }));
	const interruptAll = vi.fn((): readonly SubagentSnapshot[] => []);
	const sendMessage = vi.fn(async (target: string) => snapshot(target, "explorer", "running"));
	const followUp = vi.fn(async (target: string) => snapshot(target, "explorer", "running"));
	const wait = vi.fn(async (): Promise<SubagentWaitResult> => fixture.waitResult);
	const fixture: {
		listed: SubagentSnapshot[];
		waitResult: SubagentWaitResult;
		readonly spawn: typeof spawn;
		readonly spawnMany: typeof spawnMany;
		readonly interrupt: typeof interrupt;
		readonly interruptAll: typeof interruptAll;
		readonly sendMessage: typeof sendMessage;
		readonly followUp: typeof followUp;
		readonly wait: typeof wait;
		readonly port: SubagentCoordinatorPort;
	} = {
		listed: [],
		waitResult: { timedOut: false, agents: [] },
		spawn,
		spawnMany,
		interrupt,
		interruptAll,
		sendMessage,
		followUp,
		wait,
		port: {
			list: () => fixture.listed,
			get: (target) => fixture.listed.find((entry) => entry.id === target || entry.taskName === target),
			clearFinished: () => 0,
			registeredTypeIds: () => ["explorer", "general"],
			spawn,
			spawnMany,
			sendMessage,
			followUp,
			interrupt,
			interruptAll,
			wait,
			dispose: async () => {},
		},
	};
	return fixture;
}

function snapshot(
	taskName: string,
	agentType: string,
	status: CodingAgentSubagentSnapshot["status"],
): CodingAgentSubagentSnapshot {
	return {
		id: "child-1",
		taskName,
		path: `/root/${taskName}`,
		agentType,
		status,
		task: `task ${taskName}`,
		parentSessionId: "parent-1",
		startedAt: 1,
		usage: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, costTotal: 0 },
		generation: 1,
	};
}

function execute<TInput extends object>(tool: RuntimeToolDefinition<TInput>, input: TInput) {
	return tool.execute({
		sessionId: "session-1",
		turnId: "turn-1",
		toolCallId: "tool-call-1",
		input,
		signal: new AbortController().signal,
	});
}

function detailedTask(objective: string) {
	return {
		history: "The root already inspected the relevant architecture and decisions.",
		current_state: "The existing behavior and failing boundary are known.",
		objective,
		scope: "Only the assigned non-overlapping files and behavior.",
		constraints: ["Preserve public contracts", "Do not overwrite unrelated changes"],
		relevant_context: ["Use current source and tests as facts"],
		deliverables: ["A complete implementation", "A concise result report"],
		validation: ["Run the directly related functional tests"],
	};
}
