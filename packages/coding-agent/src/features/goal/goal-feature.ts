import type {
	AgentFeatureDefinition,
	ContextProvider,
	ModelCallContributionProvider,
} from "@vetta/runtime-core/kernel";
import type { CodingAgentGoalSnapshot, CodingAgentGoalState } from "./contracts.js";
import { GOAL_INSTRUCTION_ID, renderGoalInstructions } from "./goal-instructions.js";
import type { CodingAgentGoalRuntime } from "./goal-runtime.js";
import { createGoalTools } from "./tools.js";

const GOAL_INSTRUCTION_PRIORITY = 950;
/**
 * The tools an active goal is told to call. Loading them when the goal starts puts their definitions
 * into the history while the context is short, instead of a tool_search near the end of a long goal.
 */
const ACTIVE_GOAL_TOOL_NAMES = ["get_goal", "update_goal"] as const;

type RetainedGoalInstruction = Pick<CodingAgentGoalState, "goalId" | "objective">;

function readActiveGoalInstruction(goal: CodingAgentGoalSnapshot): RetainedGoalInstruction | undefined {
	return goal?.status === "active" ? { goalId: goal.goalId, objective: goal.objective } : undefined;
}

export function createCodingAgentGoalFeature(
	runtime: CodingAgentGoalRuntime,
	now: () => number,
	loadTools?: (toolNames: readonly string[], goalId: string) => void,
): AgentFeatureDefinition {
	const tools = createGoalTools(runtime, (goal) => loadTools?.(ACTIVE_GOAL_TOOL_NAMES, goal.goalId));
	const startupContext: ContextProvider = {
		id: "coding-agent.goal-start",
		async provide(input, signal) {
			signal.throwIfAborted();
			if (input.input || runtime.readState()?.status !== "active") return [];
			// Continue has no user input; provide a transient trigger even when history is empty.
			return [
				{
					role: "user",
					content: "Begin working toward the active goal defined in the system instructions.",
					timestamp: now(),
				},
			];
		},
	};
	const createProvider = (boundForTurn: boolean): ModelCallContributionProvider => {
		// Retain the active goal block for the rest of the same turn after update_goal transitions it to
		// complete/blocked/paused, so the closing summary request does not bust the entire prompt cache.
		let retainedGoal = boundForTurn ? readActiveGoalInstruction(runtime.readState()) : undefined;
		return {
			id: "coding-agent.goal",
			bindForTurn: () => createProvider(true),
			async contribute(context) {
				context.signal.throwIfAborted();
				const goal = runtime.readState();
				const activeGoal = readActiveGoalInstruction(goal);
				// Loading is append-only and idempotent, so the tools stay loaded after the goal ends.
				if (activeGoal) {
					loadTools?.(ACTIVE_GOAL_TOOL_NAMES, activeGoal.goalId);
					if (boundForTurn) retainedGoal = activeGoal;
				}
				const instructionGoal =
					activeGoal ??
					(boundForTurn && retainedGoal && goal?.goalId === retainedGoal.goalId ? retainedGoal : undefined);
				return {
					tools,
					...(instructionGoal
						? {
								instructions: [
									{
										id: GOAL_INSTRUCTION_ID,
										content: renderGoalInstructions(instructionGoal),
										priority: GOAL_INSTRUCTION_PRIORITY,
									},
								],
							}
						: {}),
				};
			},
		};
	};
	return {
		id: "coding-agent.goal",
		async prepare(context) {
			context.signal.throwIfAborted();
			return {
				async contribute(contributionContext) {
					contributionContext.signal.throwIfAborted();
					return { modelCallProviders: [createProvider(false)], contextProviders: [startupContext] };
				},
				async dispose() {},
			};
		},
	};
}
