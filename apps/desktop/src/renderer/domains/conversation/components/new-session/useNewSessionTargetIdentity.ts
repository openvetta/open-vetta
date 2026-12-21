import { useAgentAvatarResolver } from "@shared/agent-teams/agent-avatar";
import { useAgentProfiles } from "@shared/agent-teams/agent-profile-directory";
import type { NewSessionHeroIdentity } from "@vetta-org/theme-ui";
import { useMemo } from "react";
import { resolveNewSessionTargetIdentity } from "./new-session-target-identity";
import type { NewSessionTargetKey } from "./target";

/**
 * 选中的智能体在 hero 上的身份（名称、描述、头像）。
 *
 * 名录加载失败这里不报错：同屏的选择器已经有重试入口，hero 静默留在问候语，
 * 不要为同一次失败弹两处提示。
 */
export function useNewSessionTargetIdentity(targetKey: NewSessionTargetKey | null): NewSessionHeroIdentity | null {
	const profiles = useAgentProfiles();
	const resolveAvatar = useAgentAvatarResolver();

	return useMemo(
		() => resolveNewSessionTargetIdentity(profiles, targetKey, resolveAvatar),
		[profiles, resolveAvatar, targetKey],
	);
}
