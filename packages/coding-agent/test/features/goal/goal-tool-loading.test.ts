import type { ModelCallContributionContext, RuntimeToolDefinition } from "@vetta/runtime-core/kernel";
import { SessionExtensionComposition } from "@vetta/runtime-core/session-extensions";
import { afterEach, describe, expect, it } from "vitest";
import {
	CODING_AGENT_GOAL_CREATE,
	CODING_AGENT_GOAL_STATE_READ,
	createCodingAgentGoalSessionExtension,
} from "../../../src/features/goal/index.js";
import {
	CODING_AGENT_TOOL_DISCLOSURE_RUNTIME,
	createCodingAgentToolDisclosureSessionExtension,
} from "../../../src/features/tool-disclosure/index.js";

const signal = new AbortController().signal;
const SCOPE = { mode: "scope", scope: "cli" } as const;

describe("goal tools stay loaded while a goal is active", () => {
	const disposals: Array<() => Promise<void> | void> = [];

	afterEach(async () => {
		for (const dispose of disposals.splice(0).reverse()) await dispose();
	});

	async function createSession() {
		let id = 0;
		let composition: SessionExtensionComposition | undefined;
		composition = await SessionExtensionComposition.create({
			createId: () => `id-${++id}`,
			definitions: [
				createCodingAgentGoalSessionExtension({
					scenario: "conversation",
					loadTools: (toolNames, goalId) => {
						composition?.services
							.require(CODING_AGENT_TOOL_DISCLOSURE_RUNTIME)
							.activate(toolNames, { kind: "goal", goalId });
					},
				}),
				createCodingAgentToolDisclosureSessionExtension({ readMcpCatalog: () => [] }),
			],
		});
		const session = composition;
		disposals.push(() => session.dispose());
		const prepared = await session.features[0]?.prepare({ signal });
		if (!prepared) throw new Error("Expected goal feature");
		disposals.push(() => prepared.dispose());
		const goalProvider = (await prepared.contribute({ signal })).modelCallProviders?.[0];
		if (!goalProvider) throw new Error("Expected goal model-call provider");
		const provider = goalProvider;
		const disclosure = session.services.require(CODING_AGENT_TOOL_DISCLOSURE_RUNTIME);

		/** One model call: the goal contributes, then the frame partitions the eligible tools. */
		async function modelCall() {
			const contribution = await provider.contribute({ signal } as ModelCallContributionContext);
			const eligible = new Map<string, RuntimeToolDefinition>([
				["read", readTool],
				...(contribution.tools ?? []).map((tool) => [tool.name, tool] as const),
			]);
			const partition = disclosure.partition({ activation: SCOPE, eligible });
			const listed = [...partition.listed.values()]
				.sort((left, right) => (left.modelOrder ?? 0) - (right.modelOrder ?? 0))
				.map(({ name }) => name);
			// Tools loaded in this window run by name but are never listed; the model reads them from an announcement.
			const runnable = new Map([...partition.listed, ...partition.late, ...partition.unlisted]);
			return {
				listed,
				late: [...partition.late.keys()],
				tools: runnable,
				unlisted: partition.unlisted,
				announce: () => disclosure.takeAnnouncement(eligible),
			};
		}

		return { composition: session, disclosure, modelCall };
	}

	it("loads get_goal and update_goal once when the model starts a goal, so finishing it needs no tool_search", async () => {
		const session = await createSession();
		const idle = await session.modelCall();
		expect(idle.listed).toEqual(["read", "tool_search"]);

		// The user asks for a goal; the model loads create_goal through tool_search and calls it.
		session.disclosure.activate(["create_goal"], { kind: "search", query: "goal" });
		const beforeGoal = await session.modelCall();
		expect(beforeGoal.listed).toEqual(["read", "tool_search"]);
		expect(beforeGoal.late).toEqual(["create_goal"]);
		// The definition of create_goal goes out with the tool_search result.
		expect(beforeGoal.announce()).toContain("## create_goal");
		await beforeGoal.tools.get("create_goal")?.execute({
			sessionId: "s",
			turnId: "t",
			toolCallId: "create",
			input: { objective: "Ship a verified change" },
			signal,
		});

		// Starting the goal loaded the goal tools, and the create_goal result carries their definitions.
		const working = await session.modelCall();
		expect(working.late).toEqual(["create_goal", "get_goal", "update_goal"]);
		const announcement = working.announce() ?? "";
		expect(announcement).toContain("## get_goal");
		expect(announcement).toContain("## update_goal");
		expect(announcement).not.toContain("## create_goal");
		// The request's tool list never moved.
		expect(working.listed).toEqual(idle.listed);

		const goal = session.composition.invokeSync(CODING_AGENT_GOAL_STATE_READ, undefined);
		if (!goal) throw new Error("Expected an active goal");
		await working.tools.get("update_goal")?.execute({
			sessionId: "s",
			turnId: "t",
			toolCallId: "update",
			input: { goal_id: goal.goalId, status: "complete" },
			signal,
		});

		// The closing request after update_goal keeps the exact tool array of the goal's requests.
		const closing = await session.modelCall();
		expect(session.composition.invokeSync(CODING_AGENT_GOAL_STATE_READ, undefined)?.status).toBe("complete");
		expect(closing.listed).toEqual(working.listed);
		expect(closing.announce()).toBeUndefined();
		expect(session.disclosure.readLedger().sequence).toEqual(["create_goal", "get_goal", "update_goal"]);
	});

	it("loads the goal tools for a goal started from the app and announces them with the first tool result", async () => {
		const session = await createSession();
		session.composition.invokeSync(CODING_AGENT_GOAL_CREATE, { objective: "Started from the goal button" });

		const first = await session.modelCall();
		const second = await session.modelCall();

		expect(first.listed).toEqual(["read", "tool_search"]);
		expect(first.late).toEqual(["get_goal", "update_goal"]);
		expect([...first.unlisted.keys()]).toEqual(["create_goal"]);
		expect(second.listed).toEqual(first.listed);
		const announcement = first.announce() ?? "";
		expect(announcement).toContain("## get_goal");
		expect(announcement).toContain("## update_goal");
		// Once delivered, it is not repeated.
		expect(second.announce()).toBeUndefined();
	});
});

const readTool: RuntimeToolDefinition = {
	name: "read",
	label: "read",
	description: "Read a file.",
	inputSchema: { type: "object", properties: {} },
	modelOrder: 100,
	async execute() {
		return { content: [] };
	},
};
