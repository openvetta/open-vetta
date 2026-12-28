import { DESKTOP_DEFAULT_EXECUTION_MODE } from "@/shared/execution-mode-defaults";
import { sandboxReasonKey } from "@/shared/sandbox-unavailable";
import { cn } from "@shared/lib/utils";
import { type SessionExecutionMode, defaultExecutionModeAtom } from "@shared/store/atoms";
import { StageChoiceCard } from "@vetta-org/theme-ui/shared";
import { useAtom } from "jotai";
import { useCallback, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { StepHeading } from "../StepHeading";

export interface ExecutionModeStepModel {
	readonly mode: SessionExecutionMode;
	readonly sandboxUnavailableReason: string | null;
	readonly saving: boolean;
	readonly selectMode: (mode: SessionExecutionMode) => Promise<void>;
}

export function useExecutionModeStepModel(): ExecutionModeStepModel {
	const { t } = useTranslation(["common", "chat"]);
	const [mode, setMode] = useAtom(defaultExecutionModeAtom);
	const [sandboxUnavailableReasonKey, setSandboxUnavailableReasonKey] = useState<string | null>(null);
	const [saving, setSaving] = useState(false);

	useEffect(() => {
		let cancelled = false;
		void window.vetta.config.get().then((config) => {
			if (cancelled) return;
			setMode(config.defaultExecutionMode ?? DESKTOP_DEFAULT_EXECUTION_MODE);
			const capability = config.sandbox ?? config.linuxSandbox;
			if (capability?.status === "unavailable") {
				setSandboxUnavailableReasonKey(sandboxReasonKey(capability.reason, config.sandbox?.platform ?? "linux"));
				return;
			}
			setSandboxUnavailableReasonKey(null);
		});
		return () => {
			cancelled = true;
		};
	}, [setMode]);

	const selectMode = useCallback(
		async (nextMode: SessionExecutionMode) => {
			setSaving(true);
			try {
				await window.vetta.config.set({ defaultExecutionMode: nextMode });
				setMode(nextMode);
			} finally {
				setSaving(false);
			}
		},
		[setMode],
	);

	const sandboxUnavailableReason =
		sandboxUnavailableReasonKey === null
			? null
			: t(`chat:sandboxReason.${sandboxUnavailableReasonKey}`, { defaultValue: sandboxUnavailableReasonKey });

	return { mode, sandboxUnavailableReason, saving, selectMode };
}

const MODES = [
	{
		value: "sandbox",
		icon: "icon-[solar--shield-check-linear]",
		titleKey: "setupWizard.executionMode.sandbox",
		descKey: "setupWizard.executionMode.sandboxDesc",
	},
	{
		value: "full-access",
		icon: "icon-[solar--shield-warning-linear]",
		titleKey: "setupWizard.executionMode.fullAccess",
		descKey: "setupWizard.executionMode.fullAccessDesc",
	},
] as const;

export function ExecutionModeStepView({ model }: { model: ExecutionModeStepModel }): JSX.Element {
	const { t } = useTranslation("common");
	const sandboxDisabled = model.sandboxUnavailableReason !== null;

	return (
		<div className="flex flex-col gap-9">
			<StepHeading title={t("setupWizard.executionMode.title")} subtitle={t("setupWizard.executionMode.subtitle")} />
			<div
				role="radiogroup"
				aria-label={t("setupWizard.executionMode.title")}
				className="grid grid-cols-[repeat(auto-fit,minmax(220px,1fr))] gap-4"
			>
				{MODES.map((option) => {
					const disabled = option.value === "sandbox" && sandboxDisabled;
					return (
						<StageChoiceCard
							key={option.value}
							role="radio"
							selected={model.mode === option.value && !disabled}
							disabled={model.saving || disabled}
							onClick={() => void model.selectMode(option.value)}
							className={cn("flex flex-col p-5", disabled && "opacity-50")}
						>
							<span
								className={cn(
									option.icon,
									"size-6",
									option.value === "sandbox" ? "text-primary" : "text-muted-foreground",
								)}
							/>
							<span className="mt-8 text-[14px] font-medium text-foreground">{t(option.titleKey)}</span>
							<span className="mt-1.5 text-[12px] leading-relaxed text-muted-foreground">{t(option.descKey)}</span>
						</StageChoiceCard>
					);
				})}
			</div>
			{model.sandboxUnavailableReason && (
				<p className="text-[12px] leading-relaxed text-amber-600 dark:text-amber-400">
					{t("setupWizard.executionMode.unavailable", { reason: model.sandboxUnavailableReason })}
				</p>
			)}
		</div>
	);
}

export function ExecutionModeStep(): JSX.Element {
	const model = useExecutionModeStepModel();
	return <ExecutionModeStepView model={model} />;
}
