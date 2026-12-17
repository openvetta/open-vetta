import type { AgentProfile, AgentTeamDocument, TeamDefinition } from "@vetta/agent-team";
import { RETIRED_HOST_AGENT_PROFILE_IDS } from "../agent-profiles/retired-host-profiles.js";

/** 宿主当年随包铺下的四支团队。新的预设团队由扩展铺，id 与它们不同。 */
const RETIRED_TEAM_IDS: ReadonlySet<string> = new Set([
	"2f631500-0d58-4458-a595-9e403affa08e", // Dev Team
	"9c975a15-1a00-4b1d-b646-0c1d76c43e3c", // Deep Research
	"742016f1-0f8b-4d9f-a86b-6863ed6cb58a", // Growth & Content
	"6efa6897-3e38-499c-92b4-ceeb5725b069", // Biz Strategy
]);

/**
 * 清掉宿主留下的装机残骸，只跑一次。
 *
 * 必须在扩展回填之后跑：被扩展接管的角色那时已经盖上提供方的戳，这里据此放过它们，用户改过的
 * 名字、@handle 与能力也就一并留住。用户自建的资源永远不动；只有引用了被清理档案的成员会被摘掉
 * ——那种成员本来也已经跑不起来。
 *
 * 返回 undefined 表示没有任何改动。
 */
export function dropRetiredHostPresets(
	document: AgentTeamDocument,
	now: number = Date.now(),
): AgentTeamDocument | undefined {
	const removedAgentIds = new Set(
		document.agents
			.filter((agent) => RETIRED_HOST_AGENT_PROFILE_IDS.has(agent.id) && !agent.source)
			.map((agent) => agent.id),
	);
	const removedTeamIds = new Set(
		document.teams.filter((team) => RETIRED_TEAM_IDS.has(team.id)).map((team) => team.id),
	);
	if (removedAgentIds.size === 0 && removedTeamIds.size === 0) return undefined;

	const teams: TeamDefinition[] = [];
	for (const team of document.teams) {
		if (removedTeamIds.has(team.id)) continue;
		const members = team.members.filter((member) => !removedAgentIds.has(member.binding.agentProfileId));
		if (members.length === team.members.length) {
			teams.push(team);
			continue;
		}
		if (members.length === 0) {
			// 整支队都指向被清理的档案，留一个空壳没有意义。
			removedTeamIds.add(team.id);
			continue;
		}
		teams.push({
			...team,
			revision: team.revision + 1,
			leaderMemberId: members.some((member) => member.id === team.leaderMemberId)
				? team.leaderMemberId
				: members[0]!.id,
			members,
			updatedAt: now,
		});
	}

	const agents: AgentProfile[] = document.agents.filter(
		(agent) =>
			!removedAgentIds.has(agent.id) && !(agent.scope.kind === "team" && removedTeamIds.has(agent.scope.teamId)),
	);

	return { ...document, revision: document.revision + 1, agents, teams };
}
