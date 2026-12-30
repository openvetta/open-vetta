import type { ActivityTabKey } from "@shared/lib/project-profile";
import {
	backgroundTasksBySessionAtom,
	getBackgroundTasksForSession,
	getSubagentsForSession,
	isSubagentActive,
	openActivityTabAtom,
	useSubagentsBySession,
} from "@shared/store/atoms";
import { useAtomValue, useSetAtom } from "jotai";
import { useCallback, useMemo } from "react";
import { useTranslation } from "react-i18next";

export interface BackgroundTasksBadgeModel {
	/** Null when no running work (host renders null). */
	runningCount: number | null;
	title: string;
	onClick: () => void;
}

export function useBackgroundTasksBadgeModel(
	runtimeIds: readonly string[],
	activityWorkspaceId: string,
): BackgroundTasksBadgeModel {
	const { t } = useTranslation("chat");
	const tasksMap = useAtomValue(backgroundTasksBySessionAtom);
	const subagentsMap = useSubagentsBySession(runtimeIds);
	const openActivityTab = useSetAtom(openActivityTabAtom);

	const tasks = useMemo(
		() => runtimeIds.flatMap((runtimeId) => getBackgroundTasksForSession(tasksMap, runtimeId)),
		[tasksMap, runtimeIds],
	);
	const subagents = useMemo(
		() => runtimeIds.flatMap((runtimeId) => getSubagentsForSession(subagentsMap, runtimeId)),
		[subagentsMap, runtimeIds],
	);
	const running = useMemo(() => {
		const bash = tasks.filter((task) => task.status === "running").length;
		const sub = subagents.filter((a) => isSubagentActive(a.status)).length;
		return bash + sub;
	}, [tasks, subagents]);

	const onClick = useCallback(() => {
		openActivityTab({ workspaceId: activityWorkspaceId, key: "background-tasks" as ActivityTabKey });
	}, [activityWorkspaceId, openActivityTab]);

	return {
		runningCount: running === 0 ? null : running,
		title: t("backgroundTasksBadge.runningTasksTooltip", { count: running }),
		onClick,
	};
}
