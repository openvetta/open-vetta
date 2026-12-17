import {
	type AgentProfile,
	type AgentTeamDocument,
	type CreateAgentProfileInput,
	type DeleteAgentProfileInput,
	normalizeMentionHandle,
	previewAgentProfileDelete,
	previewAgentProfileUpdate,
	type UpdateAgentProfileInput,
} from "@vetta/agent-team";
import { agentTeamStore, PROVIDED_RESOURCE_WRITE_ERROR } from "../agent-teams/agent-team-store.js";
import { getAppLogger } from "../logger.js";
import { agentBlueprintRegistry, resolveAgentBlueprint } from "./agent-blueprint-registry.js";
import { type ResolvedAgentProfile, resolveAgentProfile } from "./agent-profile-resolution.js";

const log = getAppLogger("agent-profiles");

/**
 * The persisted agent configuration document.
 *
 * Profiles still share one document on disk with Agent Team definitions: one index,
 * one revision, and team copies of profiles stored beside library profiles. Until
 * that format is migrated, the profile store reads and writes through this gateway
 * so all writes to the document stay serialized in one place.
 */
export interface AgentConfigurationDocument {
	read(): Promise<AgentTeamDocument>;
	mutate<TResult>(
		operationName: string,
		apply: (document: AgentTeamDocument) => { readonly document: AgentTeamDocument; readonly result: TResult },
	): Promise<TResult>;
}

export interface AgentProfileStoreOptions {
	readonly createId?: () => string;
	readonly now?: () => number;
}

/**
 * Agent Profiles: the library of personas a user can bind to an ordinary
 * conversation, a scheduled task or an Agent Team member. Every reader resolves
 * profiles here rather than reaching into the configuration document.
 */
export class AgentProfileStore {
	private readonly createId: () => string;
	private readonly now: () => number;

	constructor(
		private readonly configuration: AgentConfigurationDocument,
		options: AgentProfileStoreOptions = {},
	) {
		this.createId = options.createId ?? (() => crypto.randomUUID());
		this.now = options.now ?? Date.now;
	}

	/** The profile with this id resolved into session input; undefined when it is gone or its provider is. */
	async resolve(agentProfileId: string): Promise<ResolvedAgentProfile | undefined> {
		const profile = (await this.configuration.read()).agents.find((candidate) => candidate.id === agentProfileId);
		return profile ? resolveAgentProfile(profile) : undefined;
	}

	async listBlueprints() {
		return agentBlueprintRegistry.list();
	}

	async createAgent(input: CreateAgentProfileInput): Promise<AgentProfile> {
		const profile = await this.configuration.mutate("create-agent", (document) => {
			const now = this.now();
			const blueprint = resolveAgentBlueprint(input.blueprintId);
			if (!blueprint) throw new Error(`Unknown agent blueprint: ${input.blueprintId}`);
			const created: AgentProfile = {
				id: this.createId(),
				revision: 1,
				name: input.name.trim(),
				description: input.description?.trim() ?? "",
				...(input.avatar ? { avatar: input.avatar } : {}),
				mentionHandle: normalizeMentionHandle(input.mentionHandle),
				blueprintId: input.blueprintId,
				abilities: createAgentAbilities(input.abilities, blueprint.defaultAbilities),
				scope: { kind: "library" },
				createdAt: now,
				updatedAt: now,
			};
			this.ensureUniqueHandle(document, created.mentionHandle, undefined);
			return {
				document: { ...document, revision: document.revision + 1, agents: [...document.agents, created] },
				result: created,
			};
		});
		log.info("agent profile created", { agentProfileId: profile.id, blueprintId: profile.blueprintId });
		return profile;
	}

	async updateAgent(agentProfileId: string, input: UpdateAgentProfileInput): Promise<AgentProfile> {
		const result = await this.configuration.mutate("update-agent", (document) => {
			const index = document.agents.findIndex((agent) => agent.id === agentProfileId);
			if (index < 0) throw new Error(`Agent profile not found: ${agentProfileId}`);
			const current = document.agents[index];
			// 提供方维护的档案不接受编辑：下一次插件同步会用清单重铺它，改动留不下来。
			if (current.source) throw new Error(PROVIDED_RESOURCE_WRITE_ERROR);
			if (current.revision !== input.expectedRevision)
				throw new Error("Agent profile changed; reload before saving");
			this.ensureUniqueHandle(document, normalizeMentionHandle(input.mentionHandle), agentProfileId);
			const next: AgentProfile = {
				...current,
				name: input.name.trim(),
				description: input.description.trim(),
				// 留空即清除覆盖，回到 blueprint 默认；写成空串会让下游的 `?? blueprint` 兜底失效。
				...(input.systemPrompt !== undefined ? { systemPrompt: input.systemPrompt.trim() || undefined } : {}),
				...(input.avatar ? { avatar: input.avatar } : { avatar: undefined }),
				mentionHandle: normalizeMentionHandle(input.mentionHandle),
				abilities: {
					selectionMode: input.abilities.selectionMode ?? "custom",
					skills: [...input.abilities.skills],
					mcpServers: [...input.abilities.mcpServers],
					plugins: [...input.abilities.plugins],
					...(input.abilities.extensions ? { extensions: cloneExtensions(input.abilities.extensions) } : {}),
				},
				revision: current.revision + 1,
				updatedAt: this.now(),
			};
			const agents = [...document.agents];
			agents[index] = next;
			return {
				document: { ...document, revision: document.revision + 1, agents },
				result: {
					profile: next,
					affectedTeams: previewAgentProfileUpdate(document, agentProfileId).teamIds.length,
				},
			};
		});
		log.info("agent profile updated", {
			agentProfileId,
			revision: result.profile.revision,
			affectedTeams: result.affectedTeams,
		});
		return result.profile;
	}

	async deleteAgent(agentProfileId: string, input: DeleteAgentProfileInput): Promise<void> {
		const deleted = await this.configuration.mutate("delete-agent", (document) => {
			const profile = document.agents.find((agent) => agent.id === agentProfileId);
			if (!profile) throw new Error(`Agent profile not found: ${agentProfileId}`);
			// 提供方维护的档案不接受删除：它在下次启动会被原样补回来，删除只会制造「删了又回来」
			// 的错觉，还会顺带拆掉引用它的团队。UI 也不给入口，这里是最后一道闸。
			if (profile.source) throw new Error(PROVIDED_RESOURCE_WRITE_ERROR);
			if (profile.revision !== input.expectedRevision) {
				throw new Error("Agent profile changed; reload before deleting");
			}
			const impact = previewAgentProfileDelete(document, agentProfileId);
			const expectedTeamIds = input.expectedTeamIds ?? [];
			const currentTeamIds = impact.teams.map((team) => team.teamId);
			const revisionsMatch = impact.teams.every(
				(team) => input.expectedTeamRevisions?.[team.teamId] === team.teamRevision,
			);
			if (!sameIds(expectedTeamIds, currentTeamIds) || !revisionsMatch) {
				throw new Error("Agent profile references changed; review affected teams before deleting");
			}
			const deletedTeamIds = new Set(impact.teams.filter((team) => team.deletesTeam).map((team) => team.teamId));
			const impactByTeamId = new Map(impact.teams.map((team) => [team.teamId, team]));
			const now = this.now();
			const teams = document.teams.flatMap((team) => {
				const teamImpact = impactByTeamId.get(team.id);
				if (!teamImpact) return [team];
				if (teamImpact.deletesTeam) return [];
				const removedIds = new Set(teamImpact.removedMemberIds);
				const members = team.members.filter((member) => !removedIds.has(member.id));
				return [
					{
						...team,
						revision: team.revision + 1,
						leaderMemberId: teamImpact.nextLeaderMemberId ?? team.leaderMemberId,
						members,
						updatedAt: now,
					},
				];
			});
			return {
				document: {
					...document,
					revision: document.revision + 1,
					agents: document.agents.filter(
						(agent) =>
							agent.id !== agentProfileId &&
							!(agent.scope.kind === "team" && deletedTeamIds.has(agent.scope.teamId)),
					),
					teams,
				},
				result: profile,
			};
		});
		log.info("agent profile deleted", { agentProfileId: deleted.id, revision: deleted.revision });
	}

	async previewAgentUpdate(agentProfileId: string) {
		return previewAgentProfileUpdate(await this.configuration.read(), agentProfileId);
	}

	async previewAgentDelete(agentProfileId: string) {
		return previewAgentProfileDelete(await this.configuration.read(), agentProfileId);
	}

	private ensureUniqueHandle(document: AgentTeamDocument, handle: string, exceptId: string | undefined): void {
		if (!handle) throw new Error("Mention handle must not be empty");
		if (document.agents.some((agent) => agent.id !== exceptId && agent.mentionHandle === handle))
			throw new Error(`Mention handle already exists: ${handle}`);
	}
}

export const agentProfileStore = new AgentProfileStore(agentTeamStore);

function cloneExtensions(extensions: Readonly<Record<string, readonly string[]>>): Record<string, string[]> {
	return Object.fromEntries(Object.entries(extensions).map(([id, values]) => [id, [...values]]));
}

function createAgentAbilities(
	input: CreateAgentProfileInput["abilities"],
	defaults: AgentProfile["abilities"],
): AgentProfile["abilities"] {
	const source = input ?? defaults;
	return {
		selectionMode: input?.selectionMode ?? (input ? "custom" : (defaults.selectionMode ?? "custom")),
		skills: [...(source.skills ?? defaults.skills)],
		mcpServers: [...(source.mcpServers ?? defaults.mcpServers)],
		plugins: [...(source.plugins ?? defaults.plugins)],
		...(source.extensions ? { extensions: cloneExtensions(source.extensions) } : {}),
	};
}

function sameIds(left: readonly string[], right: readonly string[]): boolean {
	if (left.length !== right.length) return false;
	const rightSet = new Set(right);
	return left.every((id) => rightSet.has(id));
}
