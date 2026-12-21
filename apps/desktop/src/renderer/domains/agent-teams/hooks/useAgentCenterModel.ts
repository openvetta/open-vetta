import { useCallback } from "react";
import type { AgentAbilitySelection, AgentProfile } from "@/shared/agent-profiles";
import { agentProfileErrorMessage, useAgentProfileResources } from "./useAgentProfileResources";

export interface AgentCenterCopy {
	/** 新建时名字留空就用它。 */
	readonly defaultName: string;
}

export interface AgentProfileEditInput {
	readonly name: string;
	readonly description: string;
	readonly avatar?: string;
	readonly mentionHandle: string;
	readonly systemPrompt?: string;
	readonly abilities: AgentAbilitySelection;
}

/** 侧栏「智能体」入口页：智能体库的列表与增删改，全部经由 `window.vetta.agentProfiles`。 */
export function useAgentCenterModel(copy: AgentCenterCopy) {
	const resources = useAgentProfileResources();
	const { profiles, setProfiles, blueprints, setError } = resources;
	const agents = profiles ?? [];

	const replaceAgent = useCallback(
		(updated: AgentProfile) =>
			setProfiles((current) => current?.map((item) => (item.id === updated.id ? updated : item))),
		[setProfiles],
	);

	const createAgent = useCallback(
		async (input: AgentProfileEditInput): Promise<AgentProfile | undefined> => {
			const blueprint = blueprints[0];
			if (!blueprint) return undefined;
			try {
				let created = await window.vetta.agentProfiles.create({
					name: input.name.trim() || copy.defaultName,
					description: input.description,
					...(input.avatar ? { avatar: input.avatar } : {}),
					mentionHandle: `agent-${agents.length + 1}`,
					blueprintId: blueprint.id,
					abilities: input.abilities,
				});
				// 创建入参不带提示词覆盖：用户在草稿里写了才补一次更新。
				if (input.systemPrompt) {
					created = await window.vetta.agentProfiles.update(created.id, {
						expectedRevision: created.revision,
						name: created.name,
						description: created.description,
						...(created.avatar ? { avatar: created.avatar } : {}),
						mentionHandle: created.mentionHandle,
						systemPrompt: input.systemPrompt,
						abilities: created.abilities,
					});
				}
				setProfiles((current) => (current ? [...current, created] : [created]));
				setError(undefined);
				return created;
			} catch (cause) {
				setError(agentProfileErrorMessage(cause));
				return undefined;
			}
		},
		[agents.length, blueprints, copy.defaultName, setError, setProfiles],
	);

	const saveAgent = useCallback(
		async (agent: AgentProfile, input: AgentProfileEditInput): Promise<AgentProfile> => {
			const updated = await window.vetta.agentProfiles.update(agent.id, {
				expectedRevision: agent.revision,
				name: input.name,
				description: input.description,
				...(input.avatar ? { avatar: input.avatar } : {}),
				mentionHandle: input.mentionHandle,
				...(input.systemPrompt !== undefined ? { systemPrompt: input.systemPrompt } : {}),
				abilities: input.abilities,
			});
			replaceAgent(updated);
			return updated;
		},
		[replaceAgent],
	);

	const deleteAgent = useCallback(
		async (agent: AgentProfile): Promise<boolean> => {
			try {
				await window.vetta.agentProfiles.delete(agent.id, { expectedRevision: agent.revision });
				setProfiles((current) => current?.filter((item) => item.id !== agent.id));
				setError(undefined);
				return true;
			} catch (cause) {
				setError(agentProfileErrorMessage(cause));
				return false;
			}
		},
		[setError, setProfiles],
	);

	return {
		loading: resources.loading,
		error: resources.error,
		loaded: profiles !== undefined,
		agents,
		blueprints,
		plugins: resources.plugins,
		capabilities: resources.capabilities,
		findAgent: (agentId: string) => agents.find((agent) => agent.id === agentId),
		actions: { createAgent, saveAgent, deleteAgent },
	};
}

export type AgentCenterModel = ReturnType<typeof useAgentCenterModel>;
