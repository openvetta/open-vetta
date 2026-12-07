import type { AgentFeatureDefinition, ModelCallContributionContext } from "@vetta/runtime-core/kernel";
import {
	type CodingAgentKnowledgeWriteOperations,
	createCodingAgentKnowledgeWritePageToolRegistration,
} from "../../features/knowledge/index.js";
import { createProgressToolRegistration } from "../../features/progress/index.js";
import {
	type CodingAgentRuntimeToolRegistration,
	type CodingAgentToolActivation,
	selectCodingAgentToolRegistrations,
} from "../../runtime-contracts/index.js";
import { CODING_AGENT_MODEL_TOOL_ORDER } from "../../tool-policy/model-tool-order.js";

export interface CodingAgentSpecializedToolOptions {
	readonly knowledgePageWriter?: CodingAgentKnowledgeWriteOperations;
}

export interface CodingAgentSpecializedToolFeatureOptions {
	readonly registrations: readonly CodingAgentRuntimeToolRegistration[];
	readonly resolveActivation: (
		context: ModelCallContributionContext,
	) => Promise<CodingAgentToolActivation> | CodingAgentToolActivation;
}

/** 组装 Coding Agent 的进度、知识写入产品 Tool。 */
export function createCodingAgentSpecializedToolRegistrations(
	options: CodingAgentSpecializedToolOptions,
): readonly CodingAgentRuntimeToolRegistration[] {
	return [
		createProgressToolRegistration({
			modelOrder: CODING_AGENT_MODEL_TOOL_ORDER.progress,
		}),
		...(options.knowledgePageWriter
			? [
					createCodingAgentKnowledgeWritePageToolRegistration({
						operations: options.knowledgePageWriter,
						modelOrder: CODING_AGENT_MODEL_TOOL_ORDER.knowledgeWrite,
					}),
				]
			: []),
	];
}

/** 专用工具按 Session 创建，避免把 Composition Root cwd 固化到其他会话。 */
export function createCodingAgentSpecializedToolFeature(
	options: CodingAgentSpecializedToolFeatureOptions,
): AgentFeatureDefinition {
	return {
		id: "coding-agent.specialized-tools",
		async prepare(context) {
			context.signal.throwIfAborted();
			return {
				async contribute() {
					return {
						modelCallProviders: [
							{
								id: "coding-agent.specialized-tools",
								async contribute(callContext) {
									callContext.signal.throwIfAborted();
									const activation = await options.resolveActivation(callContext);
									return {
										tools: selectCodingAgentToolRegistrations(options.registrations, activation).map(
											({ tool }) => tool,
										),
									};
								},
							},
						],
					};
				},
				async dispose() {},
			};
		},
	};
}
