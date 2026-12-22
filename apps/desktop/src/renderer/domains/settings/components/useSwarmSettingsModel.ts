import { useModelOptions } from "@shared/components/ModelSelect";
import { useCallback, useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import {
	DEFAULT_SWARM_SETTINGS,
	dangerousFlagProblem,
	normalizeSwarmSettings,
	SWARM_BUILTIN_DANGEROUS_COMMAND_FLAGS,
	type SwarmListEntryProblem,
	type SwarmSettings,
	sandboxReadOnlyPathProblem,
} from "@/shared/swarm-settings";
import type { EditableEntryListLabels } from "./EditableEntryList";
import { recordSettingsUsage } from "./recordSettingsUsage";

export interface SwarmSettingsLabels {
	readonly enabled: string;
	readonly enabledDescription: string;
	readonly createSkill: string;
	readonly manageSkills: string;
	readonly workersSection: string;
	readonly safetySection: string;
	readonly workerDefaultModel: string;
	readonly workerDefaultModelDescription: string;
	readonly followCoordinator: string;
	readonly workerDefaultModelUnavailable: string;
	readonly maxActiveWorkers: string;
	readonly maxActiveWorkersDescription: string;
	readonly maxWorkersPerSwarm: string;
	readonly maxWorkersPerSwarmDescription: string;
	readonly dangerousCommandFlags: string;
	readonly dangerousCommandFlagsDescription: string;
	readonly addFlag: string;
	readonly flagPlaceholder: string;
	readonly sandboxReadOnlyPaths: string;
	readonly sandboxReadOnlyPathsDescription: string;
	readonly addPath: string;
	readonly pathPlaceholder: string;
	readonly entryList: EditableEntryListLabels;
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
		/** Adds a flag, or puts it in the place of `replacing`. Returns why it was refused, null once saved. */
		saveFlag(flag: string, replacing: string | null): string | null;
		removeFlag(flag: string): void;
		/** Same as `saveFlag`, for a path workers may read. */
		saveReadOnlyPath(path: string, replacing: string | null): string | null;
		removeReadOnlyPath(path: string): void;
	};
}

/** `replacing` keeps its place in the list; a new entry goes last. */
function withEntry(list: readonly string[], entry: string, replacing: string | null): readonly string[] {
	return replacing === null ? [...list, entry] : list.map((existing) => (existing === replacing ? entry : existing));
}

export function useSwarmSettingsModel(): SwarmSettingsModel {
	const { t } = useTranslation(["settings", "common"]);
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

	const problemText = useCallback(
		(problem: SwarmListEntryProblem, invalid: string) => {
			if (problem === "invalid") return invalid;
			return problem === "duplicate" ? t("swarmSettings.entryDuplicate") : t("swarmSettings.entryListFull");
		},
		[t],
	);

	const update = useCallback((patch: Partial<SwarmSettings>) => {
		setSettings((current) => normalizeSwarmSettings({ ...current, ...patch }));
		void window.vetta.config.set({ swarm: patch });
	}, []);

	const saveFlag = useCallback(
		(flag: string, replacing: string | null) => {
			const flags = settings.dangerousCommandFlags;
			const problem = dangerousFlagProblem(
				flag,
				flags.filter((existing) => existing !== replacing),
			);
			if (problem) return problemText(problem, t("swarmSettings.flagInvalid"));
			update({ dangerousCommandFlags: withEntry(flags, flag, replacing) });
			return null;
		},
		[settings.dangerousCommandFlags, update, problemText, t],
	);
	const removeFlag = useCallback(
		(flag: string) =>
			update({ dangerousCommandFlags: settings.dangerousCommandFlags.filter((existing) => existing !== flag) }),
		[settings.dangerousCommandFlags, update],
	);

	const saveReadOnlyPath = useCallback(
		(path: string, replacing: string | null) => {
			const paths = settings.sandboxReadOnlyPaths;
			const problem = sandboxReadOnlyPathProblem(
				path,
				paths.filter((existing) => existing !== replacing),
			);
			if (problem) return problemText(problem, t("swarmSettings.pathInvalid"));
			update({ sandboxReadOnlyPaths: withEntry(paths, path, replacing) });
			return null;
		},
		[settings.sandboxReadOnlyPaths, update, problemText, t],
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
			createSkill: t("swarmSettings.createSkill"),
			manageSkills: t("swarmSettings.manageSkills"),
			workersSection: t("section_swarm-workers"),
			safetySection: t("section_swarm-safety"),
			workerDefaultModel: t("swarmSettings.workerDefaultModel"),
			workerDefaultModelDescription: t("swarmSettings.workerDefaultModelDesc"),
			followCoordinator: t("swarmSettings.followCoordinator"),
			workerDefaultModelUnavailable: t("swarmSettings.workerDefaultModelUnavailable"),
			maxActiveWorkers: t("swarmSettings.maxActiveWorkers"),
			maxActiveWorkersDescription: t("swarmSettings.maxActiveWorkersDesc"),
			maxWorkersPerSwarm: t("swarmSettings.maxWorkersPerSwarm"),
			maxWorkersPerSwarmDescription: t("swarmSettings.maxWorkersPerSwarmDesc"),
			dangerousCommandFlags: t("swarmSettings.dangerousCommandFlags"),
			dangerousCommandFlagsDescription: t("swarmSettings.dangerousCommandFlagsDesc"),
			addFlag: t("swarmSettings.addFlag"),
			flagPlaceholder: t("swarmSettings.flagPlaceholder"),
			sandboxReadOnlyPaths: t("swarmSettings.sandboxReadOnlyPaths"),
			sandboxReadOnlyPathsDescription: t("swarmSettings.sandboxReadOnlyPathsDesc"),
			addPath: t("swarmSettings.addPath"),
			pathPlaceholder: t("swarmSettings.pathPlaceholder"),
			entryList: {
				add: t("swarmSettings.addEntry"),
				locked: t("swarmSettings.entryBuiltin"),
				edit: (entry) => t("swarmSettings.editEntry", { entry }),
				remove: (entry) => t("swarmSettings.removeEntry", { entry }),
				save: t("common:actions.save"),
				cancel: t("common:actions.cancel"),
			},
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
			saveFlag,
			removeFlag,
			saveReadOnlyPath,
			removeReadOnlyPath,
		},
	};
}
