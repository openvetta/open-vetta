import { SwarmGuideRow } from "@domains/swarm/components/SwarmGuideRow";
import { ModelSelect } from "@shared/components/ModelSelect";
import { SettingRow, SettingSection } from "@vetta-org/theme-ui/settings";
import { PixelBee, SWARM_COORDINATOR_COLOR } from "@vetta-org/theme-ui/swarm";
import { Stepper, Switch } from "@vetta-org/ui";
import { SWARM_MAX_ACTIVE_WORKERS, SWARM_MAX_WORKERS_PER_SWARM } from "@/shared/swarm-settings";
import { SETTINGS_SECTION } from "../registry";
import { EditableEntryList } from "./EditableEntryList";
import type { SwarmSettingsModel } from "./useSwarmSettingsModel";

/** The swarm mode page: the switch on a card of its own, then, once it is on, the workers and what they may touch. */
export function SwarmSettingsSections({ model }: { model: SwarmSettingsModel }): JSX.Element {
	const { labels, settings, actions } = model;
	const stepperLabels = { increase: labels.increase, decrease: labels.decrease };
	return (
		<>
			{/* 页头已是「蜂巢模式」，这一组不再重复标题，只留给设置搜索定位。 */}
			<SettingSection title={null} section={SETTINGS_SECTION["swarm-mode"]}>
				<SettingRow
					icon={<PixelBee kind="queen" color={SWARM_COORDINATOR_COLOR} size={24} />}
					title={labels.enabled}
					description={labels.enabledDescription}
				>
					<Switch checked={model.enabled} onCheckedChange={actions.toggleEnabled} aria-label={labels.enabled} />
				</SettingRow>
				<SwarmGuideRow />
			</SettingSection>
			{model.enabled ? (
				<>
					<SettingSection title={labels.workersSection} section={SETTINGS_SECTION["swarm-workers"]}>
						<SettingRow title={labels.workerDefaultModel} description={labels.workerDefaultModelDescription}>
							<div className="flex flex-col items-end gap-1.5">
								<ModelSelect
									value={settings.workerDefaultModel}
									onChange={actions.setWorkerDefaultModel}
									allowClear
									clearLabel={labels.followCoordinator}
									placeholder={labels.followCoordinator}
									ariaLabel={labels.workerDefaultModel}
								/>
								{model.workerDefaultModelUnavailable ? (
									<span className="flex max-w-[18rem] items-start gap-1 text-[11px] text-amber-500">
										<span className="icon-[mdi--alert-circle-outline] mt-px h-3.5 w-3.5 shrink-0" />
										<span>{labels.workerDefaultModelUnavailable}</span>
									</span>
								) : null}
							</div>
						</SettingRow>
						<SettingRow title={labels.maxActiveWorkers} description={labels.maxActiveWorkersDescription}>
							<Stepper
								value={settings.maxActiveWorkers}
								min={SWARM_MAX_ACTIVE_WORKERS.min}
								max={SWARM_MAX_ACTIVE_WORKERS.max}
								onValueChange={actions.setMaxActiveWorkers}
								labels={stepperLabels}
								aria-label={labels.maxActiveWorkers}
							/>
						</SettingRow>
						<SettingRow
							title={labels.maxWorkersPerSwarm}
							description={labels.maxWorkersPerSwarmDescription}
							border={false}
						>
							<Stepper
								value={settings.maxWorkersPerSwarm}
								min={SWARM_MAX_WORKERS_PER_SWARM.min}
								max={SWARM_MAX_WORKERS_PER_SWARM.max}
								onValueChange={actions.setMaxWorkersPerSwarm}
								labels={stepperLabels}
								aria-label={labels.maxWorkersPerSwarm}
							/>
						</SettingRow>
					</SettingSection>
					<SettingSection title={labels.safetySection} section={SETTINGS_SECTION["swarm-safety"]}>
						<EditableEntryList
							title={labels.dangerousCommandFlags}
							description={labels.dangerousCommandFlagsDescription}
							addLabel={labels.addFlag}
							placeholder={labels.flagPlaceholder}
							labels={labels.entryList}
							lockedEntries={model.builtinFlags}
							entries={model.customFlags}
							onSave={actions.saveFlag}
							onRemove={actions.removeFlag}
						/>
						<EditableEntryList
							title={labels.sandboxReadOnlyPaths}
							description={labels.sandboxReadOnlyPathsDescription}
							addLabel={labels.addPath}
							placeholder={labels.pathPlaceholder}
							labels={labels.entryList}
							entries={settings.sandboxReadOnlyPaths}
							onSave={actions.saveReadOnlyPath}
							onRemove={actions.removeReadOnlyPath}
						/>
					</SettingSection>
				</>
			) : null}
		</>
	);
}
