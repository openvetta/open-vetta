import type { CommandMenuSessionActivity, CommandMenuSessionStatus } from "./sources";

/**
 * 侧栏启动器入口的角标：把「进行中」组里所有会话的状态折成一个。
 *
 * 与面板里的分组同一份数据、同一套判定（等回答 > 在跑 > 跑完未看），但取舍不同：
 * 角标要回答「现在要不要点开看」，所以需要用户动手的（等回答、跑完未看）压过只是在跑的。
 */
export function resolveCommandMenuTriggerIndicator(
	activity: CommandMenuSessionActivity,
): CommandMenuSessionStatus | undefined {
	for (const count of activity.waitingPaths.values()) {
		if (count > 0) return "waiting";
	}
	for (const path of activity.attentionPaths) {
		// attention 也包含在跑 / 在等的会话；只有两者都不是才算「跑完未看」。
		if (!activity.runningPaths.has(path) && !((activity.waitingPaths.get(path) ?? 0) > 0)) return "unread";
	}
	return activity.runningPaths.size > 0 ? "running" : undefined;
}
