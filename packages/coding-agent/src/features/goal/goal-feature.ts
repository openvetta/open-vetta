import type {
	AgentFeatureDefinition,
	ContextProvider,
	ModelCallContributionProvider,
} from "@vetta/runtime-core/kernel";
import { GOAL_INSTRUCTION_ID, renderGoalInstructions } from "./goal-instructions.js";
import type { CodingAgentGoalRuntime } from "./goal-runtime.js";
import { createGoalTools } from "./tools.js";

const GOAL_INSTRUCTION_PRIORITY = 950;
/**
 * The tools an active goal is told to call. Loading them when the goal starts costs one append to the
 * tool array while the context is short, instead of a tool_search near the end of a long goal.
 */
const ACTIVE_GOAL_TOOL_NAMES = ["get_goal", "update_goal"] as const;

export function createCodingAgentGoalFeature(
	runtime: CodingAgentGoalRuntime,
	now: () => number,
	loadTools?: (toolNames: readonly string[], goalId: string) => void,
): AgentFeatureDefinition {
	const tools = createGoalTools(runtime);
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
	const provider = (): ModelCallContributionProvider => ({
		id: "coding-agent.goal",
		bindForTurn: () => provider(),
		async contribute(context) {
			context.signal.throwIfAborted();
			const goal = runtime.readState();
			// Loading is append-only and idempotent, so the tools stay listed after the goal ends.
			if (goal?.status === "active") loadTools?.(ACTIVE_GOAL_TOOL_NAMES, goal.goalId);
			return {
				tools,
				...(goal?.status === "active"
					? {
							instructions: [
								{
									id: GOAL_INSTRUCTION_ID,
									content: renderGoalInstructions(goal),
									priority: GOAL_INSTRUCTION_PRIORITY,
								},
							],
						}
					: {}),
			};
		},
	});
	return {
		id: "coding-agent.goal",
		async prepare(context) {
			context.signal.throwIfAborted();
			return {
				async contribute(contributionContext) {
					contributionContext.signal.throwIfAborted();
					return { modelCallProviders: [provider()], contextProviders: [startupContext] };
				},
				async dispose() {},
			};
		},
	};
}
