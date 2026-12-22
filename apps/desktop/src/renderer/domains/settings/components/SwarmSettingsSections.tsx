import { SwarmGuideRow } from "@domains/swarm/components/SwarmGuideRow";
import { ModelSelect } from "@shared/components/ModelSelect";
import { SettingRow, SettingSection, settingRowDividerClass } from "@vetta-org/theme-ui/settings";
import { PixelBee, SWARM_COORDINATOR_COLOR } from "@vetta-org/theme-ui/swarm";
import { Button, cn, INPUT_FILL_CLASS, Input, Stepper, Switch } from "@vetta-org/ui";
import { type ReactNode, useState } from "react";
import { SWARM_MAX_ACTIVE_WORKERS, SWARM_MAX_WORKERS_PER_SWARM } from "@/shared/swarm-settings";
import { SETTINGS_SECTION } from "../registry";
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
						<ListSetting
							title={labels.dangerousCommandFlags}
							description={labels.dangerousCommandFlagsDescription}
							inputLabel={labels.addFlagPlaceholder}
							placeholder={labels.addFlagPlaceholder}
							addLabel={labels.addFlag}
							onAdd={(flag) => {
								actions.addFlag(flag);
								return true;
							}}
						>
							{model.builtinFlags.map((flag) => (
								<ListChip key={flag} text={flag} icon="icon-[solar--lock-keyhole-minimalistic-linear]" muted />
							))}
							{model.customFlags.map((flag) => (
								<ListChip
									key={flag}
									text={flag}
									removeLabel={labels.removeFlag(flag)}
									onRemove={() => actions.removeFlag(flag)}
								/>
							))}
						</ListSetting>
						<ListSetting
							title={labels.sandboxReadOnlyPaths}
							description={labels.sandboxReadOnlyPathsDescription}
							inputLabel={labels.sandboxReadOnlyPaths}
							placeholder={labels.addPathPlaceholder}
							addLabel={labels.addFlag}
							onAdd={actions.addReadOnlyPath}
						>
							{settings.sandboxReadOnlyPaths.length > 0
								? settings.sandboxReadOnlyPaths.map((path) => (
										<ListChip
											key={path}
											text={path}
											icon="icon-[solar--folder-linear]"
											removeLabel={labels.removePath(path)}
											onRemove={() => actions.removeReadOnlyPath(path)}
										/>
									))
								: null}
						</ListSetting>
					</SettingSection>
				</>
			) : null}
		</>
	);
}

/** A setting that is a list: the field that adds to it sits where other rows have their control, the entries below. */
function ListSetting({
	title,
	description,
	inputLabel,
	placeholder,
	addLabel,
	onAdd,
	children,
}: {
	title: string;
	description: string;
	inputLabel: string;
	placeholder: string;
	addLabel: string;
	/** False when the entry was refused; the draft then stays to be corrected. */
	onAdd: (entry: string) => boolean;
	children: ReactNode;
}): JSX.Element {
	const [draft, setDraft] = useState("");
	const empty = draft.trim().length === 0;
	const add = () => {
		if (!empty && onAdd(draft.trim())) setDraft("");
	};
	return (
		<div className={cn("relative", settingRowDividerClass)}>
			<SettingRow title={title} description={description} border={false}>
				<div className="relative">
					<Input
						aria-label={inputLabel}
						placeholder={placeholder}
						className={cn(INPUT_FILL_CLASS, "w-60 pr-8")}
						value={draft}
						onChange={(event) => setDraft(event.target.value)}
						onKeyDown={(event) => {
							if (event.key === "Enter" && !event.nativeEvent.isComposing) add();
						}}
					/>
					<Button
						variant="ghost"
						className="absolute top-1/2 right-1 size-6 -translate-y-1/2 p-0"
						aria-label={addLabel}
						onClick={add}
						disabled={empty}
					>
						<span className="icon-[solar--add-circle-linear] size-4" aria-hidden="true" />
					</Button>
				</div>
			</SettingRow>
			{children ? <div className="flex flex-wrap gap-1.5 px-4 pb-3">{children}</div> : null}
		</div>
	);
}

function ListChip({
	text,
	icon,
	muted = false,
	removeLabel,
	onRemove,
}: {
	text: string;
	icon?: string;
	muted?: boolean;
	removeLabel?: string;
	/** Left out for entries that stay. */
	onRemove?: () => void;
}): JSX.Element {
	return (
		<span
			className={cn(
				"flex min-h-6 max-w-full items-center gap-1.5 rounded-md bg-secondary px-2 py-0.5",
				muted ? "text-muted-foreground" : "text-foreground",
				onRemove && "pr-1",
			)}
		>
			{icon ? <span className={cn(icon, "size-3 shrink-0 text-muted-foreground")} aria-hidden="true" /> : null}
			<code className="min-w-0 font-mono text-[11.5px] leading-4 break-all">{text}</code>
			{onRemove ? (
				<button
					type="button"
					className="flex size-4 shrink-0 items-center justify-center rounded-sm text-muted-foreground outline-none transition-colors hover:bg-foreground/10 hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
					aria-label={removeLabel}
					onClick={onRemove}
				>
					<span className="icon-[mdi--close] size-3" aria-hidden="true" />
				</button>
			) : null}
		</span>
	);
}
