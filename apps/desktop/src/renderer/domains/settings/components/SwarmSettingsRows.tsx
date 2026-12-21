import { ModelSelect } from "@shared/components/ModelSelect";
import { SettingRow } from "@vetta-org/theme-ui/settings";
import { Button, cn, INPUT_FILL_CLASS, Input, Stepper, Switch } from "@vetta-org/ui";
import { useEffect, useState } from "react";
import { SWARM_MAX_ACTIVE_WORKERS, SWARM_MAX_WORKERS_PER_SWARM } from "@/shared/swarm-settings";
import type { SwarmSettingsModel } from "./useSwarmSettingsModel";

/**
 * The rows of the swarm mode page; everything below the switch only shows once it is on. Swarm skills come
 * right after the switch, since writing one is what a user does with the swarm most often.
 */
export function SwarmSettingsRows({
	model,
	onCreateSkill,
	onManageSkills,
}: {
	model: SwarmSettingsModel;
	onCreateSkill: () => void;
	onManageSkills: () => void;
}) {
	const { labels, settings, actions } = model;
	const stepperLabels = { increase: labels.increase, decrease: labels.decrease };
	return (
		<>
			<SettingRow title={labels.enabled} description={labels.enabledDescription} border={model.enabled}>
				<Switch checked={model.enabled} onCheckedChange={actions.toggleEnabled} aria-label={labels.enabled} />
			</SettingRow>
			{model.enabled ? (
				<>
					<SettingRow title={labels.skills} description={labels.skillsDescription}>
						<div className="flex items-center gap-1.5">
							<Button variant="ghost" size="sm" onClick={onManageSkills}>
								{labels.manageSkills}
							</Button>
							<Button variant="outline" size="sm" onClick={onCreateSkill}>
								{labels.createSkill}
							</Button>
						</div>
					</SettingRow>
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
					<SettingRow title={labels.maxWorkersPerSwarm} description={labels.maxWorkersPerSwarmDescription}>
						<Stepper
							value={settings.maxWorkersPerSwarm}
							min={SWARM_MAX_WORKERS_PER_SWARM.min}
							max={SWARM_MAX_WORKERS_PER_SWARM.max}
							onValueChange={actions.setMaxWorkersPerSwarm}
							labels={stepperLabels}
							aria-label={labels.maxWorkersPerSwarm}
						/>
					</SettingRow>
					<SettingRow title={labels.costPauseLimit} description={labels.costPauseLimitDescription}>
						<CostPauseLimitInput
							value={settings.costPauseLimit}
							onChange={actions.setCostPauseLimit}
							ariaLabel={labels.costPauseLimit}
						/>
					</SettingRow>
					<SettingRow title={labels.dangerousCommandFlags} description={labels.dangerousCommandFlagsDescription}>
						<DangerousFlagsEditor model={model} />
					</SettingRow>
					<SettingRow
						title={labels.sandboxReadOnlyPaths}
						description={labels.sandboxReadOnlyPathsDescription}
						border={false}
					>
						<ReadOnlyPathsEditor model={model} />
					</SettingRow>
				</>
			) : null}
		</>
	);
}

/** Empty means off; the switch beside it would add a second control for the same fact. */
function CostPauseLimitInput({
	value,
	onChange,
	ariaLabel,
}: {
	value: number | null;
	onChange(value: number | null): void;
	ariaLabel: string;
}) {
	const [draft, setDraft] = useState(value === null ? "" : String(value));
	useEffect(() => setDraft(value === null ? "" : String(value)), [value]);
	const commit = () => {
		const trimmed = draft.trim();
		const parsed = Number(trimmed);
		const next = trimmed === "" || !Number.isFinite(parsed) || parsed <= 0 ? null : parsed;
		setDraft(next === null ? "" : String(next));
		if (next !== value) onChange(next);
	};
	return (
		<div className="flex items-center gap-1.5">
			<span className="text-[13px] text-muted-foreground">$</span>
			<Input
				type="number"
				min={0}
				step="any"
				inputMode="decimal"
				aria-label={ariaLabel}
				className={cn(INPUT_FILL_CLASS, "w-24 text-right tabular-nums")}
				value={draft}
				onChange={(event) => setDraft(event.target.value)}
				onBlur={commit}
				onKeyDown={(event) => {
					if (event.key === "Enter") event.currentTarget.blur();
				}}
			/>
		</div>
	);
}

function DangerousFlagsEditor({ model }: { model: SwarmSettingsModel }) {
	const [draft, setDraft] = useState("");
	const add = () => {
		const flag = draft.trim();
		if (flag.length === 0) return;
		model.actions.addFlag(flag);
		setDraft("");
	};
	return (
		<div className="flex max-w-[24rem] flex-col items-end gap-1.5">
			<div className="flex flex-wrap justify-end gap-1">
				{model.builtinFlags.map((flag) => (
					<code key={flag} className="rounded-sm bg-muted px-1.5 py-0.5 text-[12px] text-muted-foreground">
						{flag}
					</code>
				))}
				{model.customFlags.map((flag) => (
					<span key={flag} className="flex items-center gap-0.5 rounded-sm bg-muted py-0.5 pr-0.5 pl-1.5">
						<code className="text-[12px]">{flag}</code>
						<button
							type="button"
							className="flex h-4 w-4 items-center justify-center rounded-sm text-muted-foreground hover:text-foreground"
							aria-label={model.labels.removeFlag(flag)}
							onClick={() => model.actions.removeFlag(flag)}
						>
							<span className="icon-[mdi--close] h-3 w-3" />
						</button>
					</span>
				))}
			</div>
			<div className="flex items-center gap-1.5">
				<Input
					aria-label={model.labels.addFlagPlaceholder}
					placeholder={model.labels.addFlagPlaceholder}
					className={cn(INPUT_FILL_CLASS, "w-44 font-mono text-[12px]")}
					value={draft}
					onChange={(event) => setDraft(event.target.value)}
					onKeyDown={(event) => {
						if (event.key === "Enter") add();
					}}
				/>
				<Button variant="field" onClick={add} disabled={draft.trim().length === 0}>
					{model.labels.addFlag}
				</Button>
			</div>
		</div>
	);
}

function ReadOnlyPathsEditor({ model }: { model: SwarmSettingsModel }) {
	const [draft, setDraft] = useState("");
	const add = () => {
		if (model.actions.addReadOnlyPath(draft)) setDraft("");
	};
	return (
		<div className="flex max-w-[24rem] flex-col items-end gap-1.5">
			{model.settings.sandboxReadOnlyPaths.length > 0 ? (
				<div className="flex flex-col items-end gap-1">
					{model.settings.sandboxReadOnlyPaths.map((path) => (
						<span key={path} className="flex items-center gap-0.5 rounded-sm bg-muted py-0.5 pr-0.5 pl-1.5">
							<code className="break-all text-[12px]">{path}</code>
							<button
								type="button"
								className="flex h-4 w-4 shrink-0 items-center justify-center rounded-sm text-muted-foreground hover:text-foreground"
								aria-label={model.labels.removePath(path)}
								onClick={() => model.actions.removeReadOnlyPath(path)}
							>
								<span className="icon-[mdi--close] h-3 w-3" />
							</button>
						</span>
					))}
				</div>
			) : null}
			<div className="flex items-center gap-1.5">
				<Input
					aria-label={model.labels.sandboxReadOnlyPaths}
					placeholder={model.labels.addPathPlaceholder}
					className={cn(INPUT_FILL_CLASS, "w-56 font-mono text-[12px]")}
					value={draft}
					onChange={(event) => setDraft(event.target.value)}
					onKeyDown={(event) => {
						if (event.key === "Enter") add();
					}}
				/>
				<Button variant="field" onClick={add} disabled={draft.trim().length === 0}>
					{model.labels.addFlag}
				</Button>
			</div>
		</div>
	);
}
