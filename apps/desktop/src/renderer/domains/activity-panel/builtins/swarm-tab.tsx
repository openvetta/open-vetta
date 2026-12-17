import { useSwarmLiveBusyCount } from "@domains/swarm/swarm-hooks";
import { lazy } from "react";
import { useTranslation } from "react-i18next";
import { useActivityRuntimeIds } from "../registry/context";
import type { ActivityTabDefinition } from "../registry/types";

const SwarmTabPanel = lazy(() =>
	import("@domains/swarm/components/SwarmTabPanel").then((module) => ({ default: module.SwarmTabPanel })),
);

/** Appears while a session in this workspace runs a swarm and leaves when the swarm ends. */
export const swarmTabDefinition: ActivityTabDefinition = {
	id: "swarm",
	order: 35,
	removable: true,
	source: "builtin",
	useMeta: () => {
		const { t } = useTranslation("swarm");
		const busy = useSwarmLiveBusyCount(useActivityRuntimeIds());
		if (busy === null) return null;
		return { label: t("tab"), icon: "icon-[mdi--beehive-outline]", badge: busy || undefined };
	},
	component: SwarmTabPanel,
};
