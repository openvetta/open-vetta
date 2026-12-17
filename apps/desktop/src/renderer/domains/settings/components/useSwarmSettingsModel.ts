import { useCallback, useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import {
	DEFAULT_SWARM_SETTINGS,
	normalizeSwarmSettings,
	SWARM_BUILTIN_DANGEROUS_COMMAND_FLAGS,
	type SwarmSettings,
} from "@/shared/swarm-settings";
import { recordSettingsUsage } from "./recordSettingsUsage";

export interface SwarmSettingsLabels {
	readonly enabled: string;
	readonly enabledDescription: string;
	readonly maxActiveWorkers: string;
	readonly maxActiveWorkersDescription: string;
	readonly maxWorkersPerSwarm: string;
	readonly maxWorkersPerSwarmDescription: string;
	readonly costPauseLimit: string;
	readonly costPauseLimitDescription: string;
	readonly dangerousCommandFlags: string;
	readonly dangerousCommandFlagsDescription: string;
	readonly addFlagPlaceholder: string;
	readonly addFlag: string;
	readonly removeFlag: (flag: string) => string;
	readonly increase: string;
	readonly decrease: string;
}

export interface SwarmSettingsModel {
	readonly enabled: boolean;
	readonly settings: SwarmSettings;
	/** Flags the user added; the built-in ones are listed apart and cannot be removed. */
	readonly customFlags: readonly string[];
	readonly builtinFlags: readonly string[];
	readonly labels: SwarmSettingsLabels;
	readonly actions: {
		toggleEnabled(checked: boolean): void;
		setMaxActiveWorkers(value: number): void;
		setMaxWorkersPerSwarm(value: number): void;
		setCostPauseLimit(value: number | null): void;
		addFlag(flag: string): void;
		removeFlag(flag: string): void;
	};
}

export function useSwarmSettingsModel(): SwarmSettingsModel {
	const { t } = useTranslation("settings");
	const [enabled, setEnabled] = useState(false);
	const [settings, setSettings] = useState<SwarmSettings>(DEFAULT_SWARM_SETTINGS);

	useEffect(() => {
		void window.vetta.config.get().then((config) => {
			setEnabled(config.experimental?.swarm === true);
			setSettings(normalizeSwarmSettings(config.swarm));
		});
	}, []);

	const toggleEnabled = useCallback((checked: boolean) => {
		setEnabled(checked);
		void window.vetta.config.set({ experimental: { swarm: checked } });
		recordSettingsUsage({ tab: "agent", action: checked ? "enabled" : "disabled", target: "swarm" });
	}, []);

	const update = useCallback((patch: Partial<SwarmSettings>) => {
		setSettings((current) => normalizeSwarmSettings({ ...current, ...patch }));
		void window.vetta.config.set({ swarm: patch });
	}, []);

	const addFlag = useCallback(
		(flag: string) => update({ dangerousCommandFlags: [...settings.dangerousCommandFlags, flag] }),
		[settings.dangerousCommandFlags, update],
	);
	const removeFlag = useCallback(
		(flag: string) =>
			update({ dangerousCommandFlags: settings.dangerousCommandFlags.filter((existing) => existing !== flag) }),
		[settings.dangerousCommandFlags, update],
	);

	const labels = useMemo<SwarmSettingsLabels>(
		() => ({
			enabled: t("agentSettings.swarm.enabled"),
			enabledDescription: t("agentSettings.swarm.enabledDesc"),
			maxActiveWorkers: t("agentSettings.swarm.maxActiveWorkers"),
			maxActiveWorkersDescription: t("agentSettings.swarm.maxActiveWorkersDesc"),
			maxWorkersPerSwarm: t("agentSettings.swarm.maxWorkersPerSwarm"),
			maxWorkersPerSwarmDescription: t("agentSettings.swarm.maxWorkersPerSwarmDesc"),
			costPauseLimit: t("agentSettings.swarm.costPauseLimit"),
			costPauseLimitDescription: t("agentSettings.swarm.costPauseLimitDesc"),
			dangerousCommandFlags: t("agentSettings.swarm.dangerousCommandFlags"),
			dangerousCommandFlagsDescription: t("agentSettings.swarm.dangerousCommandFlagsDesc"),
			addFlagPlaceholder: t("agentSettings.swarm.addFlagPlaceholder"),
			addFlag: t("agentSettings.swarm.addFlag"),
			removeFlag: (flag) => t("agentSettings.swarm.removeFlag", { flag }),
			increase: t("agentSettings.swarm.increase"),
			decrease: t("agentSettings.swarm.decrease"),
		}),
		[t],
	);

	return {
		enabled,
		settings,
		customFlags: settings.dangerousCommandFlags.filter(
			(flag) => !SWARM_BUILTIN_DANGEROUS_COMMAND_FLAGS.includes(flag),
		),
		builtinFlags: SWARM_BUILTIN_DANGEROUS_COMMAND_FLAGS,
		labels,
		actions: {
			toggleEnabled,
			setMaxActiveWorkers: (value) => update({ maxActiveWorkers: value }),
			setMaxWorkersPerSwarm: (value) => update({ maxWorkersPerSwarm: value }),
			setCostPauseLimit: (value) => update({ costPauseLimit: value }),
			addFlag,
			removeFlag,
		},
	};
}
