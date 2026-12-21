import { agentAvatarUrl } from "@shared/agent-teams/agent-avatar";
import type { NewSessionHeroIdentity } from "@vetta-org/theme-ui";
import type { AgentProfile } from "@/shared/agent-profiles";
import { parseAgentTargetKey } from "./target";

/** 解析档案头像；缺省只认用户自己挑的图，提供方那张要靠调用方传解析器进来。 */
export type NewSessionAvatarResolver = (subject: {
	readonly id: string;
	readonly blueprintId: string;
	readonly avatar?: string;
}) => string;

/**
 * 把选中的智能体解析成 hero 身份。
 *
 * 目标档案可能已被删除（URL 里带着旧 target 进来，或另一个窗口刚删掉它），
 * 这时返回 null 让 hero 回到问候语，而不是显示一个空壳身份。
 */
export function resolveNewSessionTargetIdentity(
	profiles: readonly AgentProfile[] | undefined,
	targetKey: string | null,
	resolveAvatar: NewSessionAvatarResolver = agentAvatarUrl,
): NewSessionHeroIdentity | null {
	const agentId = parseAgentTargetKey(targetKey);
	const agent = agentId ? profiles?.find((candidate) => candidate.id === agentId) : undefined;
	if (!agent || !targetKey) return null;
	return {
		avatars: [{ avatar: resolveAvatar(agent), blueprintId: agent.blueprintId, name: agent.name }],
		key: targetKey,
		subtitle: agent.description.trim(),
		title: agent.name,
	};
}
