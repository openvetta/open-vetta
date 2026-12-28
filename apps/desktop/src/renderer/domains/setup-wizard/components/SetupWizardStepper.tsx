import { cn } from "@shared/lib/utils";
import { useLayoutEffect, useRef } from "react";
import type { SetupWizardStepId } from "../steps";

const STEP_ICONS: Record<SetupWizardStepId, string> = {
	languageAppearance: "icon-[solar--pallete-2-linear]",
	permissions: "icon-[solar--key-linear]",
	executionMode: "icon-[solar--shield-keyhole-linear]",
	sessionGrouping: "icon-[solar--layers-minimalistic-linear]",
	welcome: "icon-[solar--rocket-2-linear]",
};

/** 每一步占的宽度，与按钮的 `w-10` 一致；选中块按它算位移。 */
const CELL_PX = 40;
const TRAVEL_MS = 460;
const MAX_STRETCH = 2;

function restingTransform(index: number): string {
	return `translateX(${index * CELL_PX}px) scale(1, 1)`;
}

/**
 * 选中块像水滴一样移动：相邻两步之间先拉长到同时盖住起点和终点，再收拢到终点并轻轻回弹；跨多步时拉长有上限，不会糊成一整条。
 * 只动 transform，由合成器播放，首次启动主线程正忙时也不掉帧；播完不留动画。
 */
function flow(element: HTMLElement, from: number, to: number): void {
	if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) return;
	const span = Math.min(Math.abs(to - from) + 1, MAX_STRETCH);
	element.animate?.(
		[
			{ transform: restingTransform(from), easing: "cubic-bezier(0.4, 0, 0.6, 1)" },
			{
				transform: `translateX(${((from + to) / 2) * CELL_PX}px) scale(${span}, 0.8)`,
				easing: "cubic-bezier(0.2, 0.7, 0.3, 1)",
				offset: 0.38,
			},
			{ transform: `translateX(${to * CELL_PX}px) scale(0.86, 1.1)`, easing: "ease-in-out", offset: 0.74 },
			{ transform: restingTransform(to) },
		],
		{ duration: TRAVEL_MS },
	);
}

/** 引导页的步骤条：一排图标，选中块在它们背后流动；每一步都能直接点过去。 */
export function SetupWizardStepper({
	labels,
	onSelect,
	progressLabel,
	stepIndex,
	steps,
}: {
	labels: readonly string[];
	onSelect: (index: number) => void;
	progressLabel: string;
	stepIndex: number;
	steps: readonly SetupWizardStepId[];
}): JSX.Element {
	const indicatorRef = useRef<HTMLSpanElement>(null);
	const previousIndexRef = useRef(stepIndex);

	useLayoutEffect(() => {
		const from = previousIndexRef.current;
		previousIndexRef.current = stepIndex;
		const indicator = indicatorRef.current;
		if (!indicator || from === stepIndex) return;
		for (const animation of indicator.getAnimations?.() ?? []) animation.cancel();
		flow(indicator, from, stepIndex);
	}, [stepIndex]);

	return (
		<nav aria-label={progressLabel} className="rounded-full bg-muted p-1 dark:bg-card">
			<ol className="relative flex">
				<span
					ref={indicatorRef}
					aria-hidden
					data-stepper-indicator=""
					className="pointer-events-none absolute top-0 left-0 h-8 w-10 rounded-full bg-primary"
					style={{ transform: restingTransform(stepIndex) }}
				/>
				{steps.map((step, index) => {
					const active = index === stepIndex;
					return (
						<li key={step}>
							<button
								type="button"
								aria-current={active ? "step" : undefined}
								aria-label={labels[index]}
								title={labels[index]}
								onClick={() => onSelect(index)}
								className={cn(
									"relative flex h-8 w-10 items-center justify-center rounded-full outline-none transition-colors duration-200 focus-visible:ring-1 focus-visible:ring-ring",
									active
										? "text-primary-foreground"
										: index < stepIndex
											? "text-foreground"
											: "text-muted-foreground/60 hover:text-foreground",
								)}
							>
								<span
									className={cn(
										STEP_ICONS[step],
										"size-4 transition-transform duration-300 ease-out motion-reduce:transition-none",
										active && "scale-110",
									)}
								/>
							</button>
						</li>
					);
				})}
			</ol>
		</nav>
	);
}
