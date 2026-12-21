import { useSwarmTabState } from "@domains/swarm/swarm-hooks";
import { lazy } from "react";
import { useTranslation } from "react-i18next";
import { useActivityRuntimeIds } from "../registry/context";
import type { ActivityTabDefinition } from "../registry/types";

const SwarmTabPanel = lazy(() =>
	import("@domains/swarm/components/SwarmTabPanel").then((module) => ({ default: module.SwarmTabPanel })),
);

/** Appears once a session in this workspace has run a swarm, and stays after it ends so it can be reviewed. */
export const swarmTabDefinition: ActivityTabDefinition = {
	id: "swarm",
	order: 35,
	removable: true,
	source: "builtin",
	useMeta: () => {
		const { t } = useTranslation("swarm");
		const swarm = useSwarmTabState(useActivityRuntimeIds());
		if (!swarm) return null;
		return {
			label: swarm.ended ? t("tabEnded") : t("tab"),
			icon: "icon-[mdi--beehive-outline]",
			badge: swarm.busy || undefined,
		};
	},
	component: SwarmTabPanel,
};
