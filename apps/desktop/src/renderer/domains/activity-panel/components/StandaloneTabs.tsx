import { withPluginTabVisibility } from "@domains/plugins/runtime/attached-tabs";
import type { ActivityTabKey } from "@shared/lib/project-profile";
import {
	attachedPluginTabsAtom,
	exitStandaloneModeAtom,
	isConversationBusyAtom,
	openActivityTabAtom,
} from "@shared/store/atoms";
import { pendingInteractionPathsAtom } from "@shared/store/pending-interactions-atoms";
import {
	closeStandaloneActivityTabAtom,
	selectStandaloneActivityTabAtom,
	standaloneActivityHostAtom,
	standaloneActivityViewAtom,
	standaloneAddableTabsAtom,
} from "@shared/store/standalone-activity-atoms";
import { StandaloneTabsView } from "@vetta-org/theme-ui/activity";
import { useAtom, useAtomValue, useSetAtom } from "jotai";
import { useMemo } from "react";
import { useTranslation } from "react-i18next";

/** 独立模式的顶栏标签；分栏时不渲染，标题照常显示。 */
export function StandaloneTabs({ sessionTitle }: { readonly sessionTitle: string }): JSX.Element | null {
	const { t } = useTranslation("project");
	const view = useAtomValue(standaloneActivityViewAtom);
	const host = useAtomValue(standaloneActivityHostAtom);
	const addable = useAtomValue(standaloneAddableTabsAtom);
	const select = useSetAtom(selectStandaloneActivityTabAtom);
	const close = useSetAtom(closeStandaloneActivityTabAtom);
	const exit = useSetAtom(exitStandaloneModeAtom);
	const openTab = useSetAtom(openActivityTabAtom);
	const [attached, setAttached] = useAtom(attachedPluginTabsAtom);
	const busy = useAtomValue(isConversationBusyAtom);
	const waitingPaths = useAtomValue(pendingInteractionPathsAtom);
	const labels = useMemo(
		() => ({
			tabList: t("standalone.tabList"),
			add: t("standalone.add"),
			close: t("standalone.close"),
			exit: t("standalone.exit"),
			running: t("standalone.sessionRunning"),
			waiting: t("standalone.sessionWaiting"),
		}),
		[t],
	);
	if (!view.enabled || !host) return null;

	const add = (key: string): void => {
		if (key.startsWith("plugin:")) {
			const next = withPluginTabVisibility(attached, host.workspaceId, key.slice("plugin:".length), true);
			if (next) setAttached(next);
		}
		openTab({ workspaceId: host.workspaceId, key: key as ActivityTabKey });
	};

	return (
		<StandaloneTabsView
			sessionTitle={sessionTitle}
			sessionStatus={waitingPaths.has(host.scope) ? "waiting" : busy ? "running" : "idle"}
			tabs={view.tabs}
			active={view.active}
			addable={addable}
			onSelect={(key) => select(key as ActivityTabKey | null)}
			onClose={(key) => close(key as ActivityTabKey)}
			onAdd={add}
			onExit={exit}
			labels={labels}
		/>
	);
}
