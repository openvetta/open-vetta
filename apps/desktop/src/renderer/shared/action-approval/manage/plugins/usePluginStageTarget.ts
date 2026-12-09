import type { InstalledPlugin } from "@preload/api.js";
import { resolvePluginIconNode } from "@shared/lib/plugin-icon";
import type { TFunction } from "i18next";
import { type ReactNode, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { formatApprovalWhyConfirm } from "../../approvalCopy";
import type { PluginStageCopy, PluginStageFact } from "./PluginApprovalStage";

export interface PluginStageTarget {
	/** Null until the list arrives, and when no installed plugin has this id. */
	plugin: InstalledPlugin | null;
	name: string;
	version?: string;
	/** The id, shown under the name only when the display name differs from it. */
	detail?: string;
	icon?: ReactNode;
	facts: PluginStageFact[];
}

/**
 * The request only carries a plugin id; the stage reads the installed plugin for its name, version,
 * icon and current state, and falls back to the bare id while loading or if it is gone.
 */
export function usePluginStageTarget(id: string | undefined): PluginStageTarget {
	const { t } = useTranslation("common");
	const [plugin, setPlugin] = useState<InstalledPlugin | null>(null);

	useEffect(() => {
		if (!id) return;
		let cancelled = false;
		void window.vetta.plugins
			.list()
			.then((items) => {
				if (!cancelled) setPlugin(items.find((item) => item.id === id) ?? null);
			})
			.catch(() => undefined);
		return () => {
			cancelled = true;
		};
	}, [id]);

	const name = plugin?.name?.trim() || id || "";
	const facts: PluginStageFact[] = [];
	if (plugin) {
		facts.push({
			key: "state",
			label: t("manageApproval.plugins.stage.facts.state"),
			value: t(`manageApproval.plugins.stage.states.${plugin.enabled ? "enabled" : "disabled"}`),
			tone: plugin.enabled ? "on" : undefined,
		});
		facts.push({
			key: "source",
			label: t("manageApproval.plugins.stage.facts.source"),
			value: t(`manageApproval.plugins.stage.sources.${plugin.source === "remote" ? "url" : plugin.source}`),
		});
		if (plugin.author) {
			facts.push({ key: "author", label: t("manageApproval.plugins.stage.facts.author"), value: plugin.author });
		}
	}
	return {
		plugin,
		name,
		version: plugin ? plugin.activeVersion || plugin.version : undefined,
		detail: id && name !== id ? id : undefined,
		icon: resolvePluginIconNode(plugin?.iconUrl, "h-6 w-6"),
		facts,
	};
}

/** The parts of the caption every plugin request shares. */
export function pluginStageCommonCopy(
	t: TFunction<"common">,
	permission: string,
	eyebrow: "install" | "manage",
): Pick<PluginStageCopy, "eyebrow" | "whyConfirm" | "reject" | "responding"> {
	return {
		eyebrow: t(`manageApproval.plugins.stage.eyebrows.${eyebrow}`),
		whyConfirm: formatApprovalWhyConfirm(t, permission),
		reject: t("actionApproval.reject"),
		responding: t("actionApproval.processing"),
	};
}
