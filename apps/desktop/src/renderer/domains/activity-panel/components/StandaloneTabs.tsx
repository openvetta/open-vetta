import type { ActivityTabKey } from "@shared/lib/project-profile";
import { isConversationBusyAtom, leaveStandaloneActivityTabAtom } from "@shared/store/atoms";
import { pendingInteractionPathsAtom } from "@shared/store/pending-interactions-atoms";
import {
	selectStandaloneActivityTabAtom,
	standaloneActivityHostAtom,
	standaloneActivityViewAtom,
} from "@shared/store/standalone-activity-atoms";
import { StandaloneTabsView } from "@vetta-org/theme-ui/activity";
import { useAtomValue, useSetAtom } from "jotai";
import { useMemo } from "react";
import { useTranslation } from "react-i18next";

/** 顶栏里的独立模式标签；当前会话没有独立标签时不渲染，标题照常显示。 */
export function StandaloneTabs({ sessionTitle }: { readonly sessionTitle: string }): JSX.Element | null {
	const { t } = useTranslation("project");
	const view = useAtomValue(standaloneActivityViewAtom);
	const scope = useAtomValue(standaloneActivityHostAtom)?.scope;
	const select = useSetAtom(selectStandaloneActivityTabAtom);
	const leave = useSetAtom(leaveStandaloneActivityTabAtom);
	const busy = useAtomValue(isConversationBusyAtom);
	const waitingPaths = useAtomValue(pendingInteractionPathsAtom);
	const labels = useMemo(
		() => ({
			tabList: t("standalone.tabList"),
			close: t("standalone.exit"),
			running: t("standalone.sessionRunning"),
			waiting: t("standalone.sessionWaiting"),
		}),
		[t],
	);
	if (view.tabs.length === 0) return null;
	return (
		<StandaloneTabsView
			sessionTitle={sessionTitle}
			sessionStatus={scope && waitingPaths.has(scope) ? "waiting" : busy ? "running" : "idle"}
			tabs={view.tabs}
			active={view.active}
			onSelect={(key) => select(key as ActivityTabKey | null)}
			onClose={(key) => leave(key as ActivityTabKey)}
			labels={labels}
		/>
	);
}
