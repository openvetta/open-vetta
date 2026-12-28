import { useCallback, useEffect, useLayoutEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { getSetupWizardSteps, type SetupWizardStepId } from "../steps";
import { isSetupWizardCompleted, markSetupWizardCompleted, SETUP_WIZARD_OPEN_EVENT } from "../storage";

/** 引导页打开期间挂在 `<html>` 上，styles.css 据此停画背后的界面。 */
const OPEN_ATTRIBUTE = "data-setup-wizard-open";

export type SetupWizardDirection = "forward" | "back";

export interface SetupWizardModel {
	readonly actions: {
		back: () => void;
		complete: () => void;
		goTo: (index: number) => void;
		next: () => void;
		skip: () => void;
	};
	readonly currentStep: SetupWizardStepId;
	/** 最近一次换步的方向，决定新内容从哪一侧进来。 */
	readonly direction: SetupWizardDirection;
	readonly isFirst: boolean;
	readonly isLast: boolean;
	readonly labels: {
		readonly back: string;
		readonly getStarted: string;
		readonly next: string;
		readonly progress: string;
		readonly skip: string;
		/** 与 steps 一一对应的步骤名。 */
		readonly steps: readonly string[];
	};
	readonly open: boolean;
	readonly stepIndex: number;
	readonly steps: readonly SetupWizardStepId[];
	readonly totalSteps: number;
}

export function useSetupWizard(): SetupWizardModel {
	const { t } = useTranslation("common");
	const [open, setOpen] = useState(() => !isSetupWizardCompleted());
	// Freeze step list for the current open session so mid-wizard login does not
	// shrink the indicator / scramble stepIndex; re-open recomputes from auth.
	const [steps, setSteps] = useState<readonly SetupWizardStepId[]>(() => getSetupWizardSteps());
	const [{ stepIndex, direction }, setPosition] = useState<{ stepIndex: number; direction: SetupWizardDirection }>({
		stepIndex: 0,
		direction: "forward",
	});

	const openWizard = useCallback(() => {
		setSteps(getSetupWizardSteps());
		setPosition({ stepIndex: 0, direction: "forward" });
		setOpen(true);
	}, []);

	useEffect(() => {
		const onOpen = () => openWizard();
		window.addEventListener(SETUP_WIZARD_OPEN_EVENT, onOpen);
		return () => window.removeEventListener(SETUP_WIZARD_OPEN_EVENT, onOpen);
	}, [openWizard]);

	const finish = useCallback(() => {
		markSetupWizardCompleted();
		setOpen(false);
	}, []);

	useLayoutEffect(() => {
		if (!open) return;
		document.documentElement.setAttribute(OPEN_ATTRIBUTE, "");
		return () => document.documentElement.removeAttribute(OPEN_ATTRIBUTE);
	}, [open]);

	const goTo = useCallback(
		(index: number) => {
			const target = Math.min(Math.max(index, 0), steps.length - 1);
			setPosition((current) =>
				target === current.stepIndex
					? current
					: { stepIndex: target, direction: target > current.stepIndex ? "forward" : "back" },
			);
		},
		[steps.length],
	);
	const next = useCallback(() => goTo(stepIndex + 1), [goTo, stepIndex]);
	const back = useCallback(() => goTo(stepIndex - 1), [goTo, stepIndex]);

	const currentStep = steps[stepIndex] ?? steps[0];
	const isFirst = stepIndex === 0;
	const isLast = stepIndex === steps.length - 1;

	const labels = useMemo(
		() => ({
			back: t("setupWizard.back"),
			getStarted: t("setupWizard.getStarted"),
			next: t("setupWizard.next"),
			progress: t("setupWizard.progress", { current: stepIndex + 1, total: steps.length }),
			skip: t("setupWizard.skip"),
			steps: steps.map((step) => t(`setupWizard.${step}.title`)),
		}),
		[stepIndex, steps, t],
	);

	return {
		actions: {
			back,
			complete: finish,
			goTo,
			next,
			skip: finish,
		},
		currentStep,
		direction,
		isFirst,
		isLast,
		labels,
		open,
		stepIndex,
		steps,
		totalSteps: steps.length,
	};
}
