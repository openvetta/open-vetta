import { useModelOptions } from "@shared/components/ModelSelect";
import { useCallback, useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import {
	DEFAULT_SWARM_SETTINGS,
	isSandboxReadOnlyPath,
	normalizeSwarmSettings,
	SWARM_BUILTIN_DANGEROUS_COMMAND_FLAGS,
	type SwarmSettings,
} from "@/shared/swarm-settings";
import { recordSettingsUsage } from "./recordSettingsUsage";

export interface SwarmSettingsLabels {
	readonly enabled: string;
	readonly enabledDescription: string;
	readonly skills: string;
	readonly skillsDescription: string;
	readonly createSkill: string;
	readonly manageSkills: string;
	readonly workerDefaultModel: string;
	readonly workerDefaultModelDescription: string;
	readonly followCoordinator: string;
	readonly workerDefaultModelUnavailable: string;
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
	readonly sandboxReadOnlyPaths: string;
	readonly sandboxReadOnlyPathsDescription: string;
	readonly addPathPlaceholder: string;
	readonly removePath: (path: string) => string;
	readonly increase: string;
	readonly decrease: string;
}

export interface SwarmSettingsModel {
	readonly enabled: boolean;
	readonly settings: SwarmSettings;
	/** Flags the user added; the built-in ones are listed apart and cannot be removed. */
	readonly customFlags: readonly string[];
	readonly builtinFlags: readonly string[];
	/** The default worker model is set but no longer among the user's models; workers use the coordinator's. */
	readonly workerDefaultModelUnavailable: boolean;
	readonly labels: SwarmSettingsLabels;
	readonly actions: {
		toggleEnabled(checked: boolean): void;
		/** null follows the coordinator's model. */
		setWorkerDefaultModel(key: string | null): void;
		setMaxActiveWorkers(value: number): void;
		setMaxWorkersPerSwarm(value: number): void;
		setCostPauseLimit(value: number | null): void;
		addFlag(flag: string): void;
		removeFlag(flag: string): void;
		/** False when the path is neither absolute nor under `~/`, so nothing was added. */
		addReadOnlyPath(path: string): boolean;
		removeReadOnlyPath(path: string): void;
	};
}

export function useSwarmSettingsModel(): SwarmSettingsModel {
	const { t } = useTranslation("settings");
	// Same reading as new sessions (resolve-session-config): on unless the user turned it off.
	const [enabled, setEnabled] = useState(true);
	const [settings, setSettings] = useState<SwarmSettings>(DEFAULT_SWARM_SETTINGS);
	const { options: modelOptions } = useModelOptions();

	useEffect(() => {
		void window.vetta.config.get().then((config) => {
			setEnabled(config.experimental?.swarm !== false);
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

	const addReadOnlyPath = useCallback(
		(path: string) => {
			if (!isSandboxReadOnlyPath(path.trim())) return false;
			update({ sandboxReadOnlyPaths: [...settings.sandboxReadOnlyPaths, path.trim()] });
			return true;
		},
		[settings.sandboxReadOnlyPaths, update],
	);
	const removeReadOnlyPath = useCallback(
		(path: string) =>
			update({ sandboxReadOnlyPaths: settings.sandboxReadOnlyPaths.filter((existing) => existing !== path) }),
		[settings.sandboxReadOnlyPaths, update],
	);

	const labels = useMemo<SwarmSettingsLabels>(
		() => ({
			enabled: t("swarmSettings.enabled"),
			enabledDescription: t("swarmSettings.enabledDesc"),
			skills: t("swarmSettings.skills"),
			skillsDescription: t("swarmSettings.skillsDesc"),
			createSkill: t("swarmSettings.createSkill"),
			manageSkills: t("swarmSettings.manageSkills"),
			workerDefaultModel: t("swarmSettings.workerDefaultModel"),
			workerDefaultModelDescription: t("swarmSettings.workerDefaultModelDesc"),
			followCoordinator: t("swarmSettings.followCoordinator"),
			workerDefaultModelUnavailable: t("swarmSettings.workerDefaultModelUnavailable"),
			maxActiveWorkers: t("swarmSettings.maxActiveWorkers"),
			maxActiveWorkersDescription: t("swarmSettings.maxActiveWorkersDesc"),
			maxWorkersPerSwarm: t("swarmSettings.maxWorkersPerSwarm"),
			maxWorkersPerSwarmDescription: t("swarmSettings.maxWorkersPerSwarmDesc"),
			costPauseLimit: t("swarmSettings.costPauseLimit"),
			costPauseLimitDescription: t("swarmSettings.costPauseLimitDesc"),
			dangerousCommandFlags: t("swarmSettings.dangerousCommandFlags"),
			dangerousCommandFlagsDescription: t("swarmSettings.dangerousCommandFlagsDesc"),
			addFlagPlaceholder: t("swarmSettings.addFlagPlaceholder"),
			addFlag: t("swarmSettings.addFlag"),
			removeFlag: (flag) => t("swarmSettings.removeFlag", { flag }),
			sandboxReadOnlyPaths: t("swarmSettings.sandboxReadOnlyPaths"),
			sandboxReadOnlyPathsDescription: t("swarmSettings.sandboxReadOnlyPathsDesc"),
			addPathPlaceholder: t("swarmSettings.addPathPlaceholder"),
			removePath: (path) => t("swarmSettings.removePath", { path }),
			increase: t("swarmSettings.increase"),
			decrease: t("swarmSettings.decrease"),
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
		// An empty catalog is still loading (or has no models at all): say nothing rather than guess.
		workerDefaultModelUnavailable:
			settings.workerDefaultModel !== null &&
			modelOptions.length > 0 &&
			!modelOptions.some((option) => option.key === settings.workerDefaultModel),
		labels,
		actions: {
			toggleEnabled,
			setWorkerDefaultModel: (key) => update({ workerDefaultModel: key }),
			setMaxActiveWorkers: (value) => update({ maxActiveWorkers: value }),
			setMaxWorkersPerSwarm: (value) => update({ maxWorkersPerSwarm: value }),
			setCostPauseLimit: (value) => update({ costPauseLimit: value }),
			addFlag,
			removeFlag,
			addReadOnlyPath,
			removeReadOnlyPath,
		},
	};
}
