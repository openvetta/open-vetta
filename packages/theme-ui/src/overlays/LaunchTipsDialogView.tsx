import { Dialog } from "radix-ui";
import { AnimatePresence, motion } from "motion/react";
import { type JSX, type ReactNode, useEffect, useRef, useState } from "react";
import { Button } from "@vetta-org/ui";
import { cn } from "@vetta-org/ui/utils";
import { StageDialogContent } from "../shared/StageDialogContent";

export interface LaunchTipsDialogSlide {
	readonly id: string;
	readonly content: ReactNode;
}

export interface LaunchTipsDialogViewLabels {
	readonly back: string;
	readonly done: string;
	readonly next: string;
	readonly skip: string;
}

export interface LaunchTipsDialogViewProps {
	readonly visible: boolean;
	/** 右侧固定文案区的标题，同时作为对话框的无障碍名称。 */
	readonly title: string;
	/** 右侧固定文案区的说明。 */
	readonly description: string;
	readonly slides: ReadonlyArray<LaunchTipsDialogSlide>;
	readonly index: number;
	readonly labels: LaunchTipsDialogViewLabels;
	readonly onNext: () => void;
	readonly onBack: () => void;
	readonly onSkip: () => void;
}

const slideTransition = { duration: 0.2, ease: [0.25, 0.1, 0.25, 1] as const };

/**
 * 更新后首次启动的新功能提示：舞台中央左侧是当前这一屏的卡片，右侧固定位置是文案与操作按钮。
 * 遮罩不响应点击，只能通过右侧按钮跳过或走完最后一屏离开。
 */
export function LaunchTipsDialogView({
	visible,
	title,
	description,
	slides,
	index,
	labels,
	onNext,
	onBack,
	onSkip,
}: LaunchTipsDialogViewProps): JSX.Element {
	const currentIndex = Math.max(0, Math.min(index, slides.length - 1));
	const current = slides[currentIndex];
	const isFirst = currentIndex === 0;
	const isLast = slides.length > 0 && currentIndex === slides.length - 1;
	const open = visible && Boolean(current);

	// 根据前后两屏的位置决定滑入方向，关闭后重新打开从右侧进入。
	const [direction, setDirection] = useState(0);
	const previousIndex = useRef(currentIndex);
	useEffect(() => {
		if (!open) {
			previousIndex.current = 0;
			setDirection(0);
			return;
		}
		if (currentIndex !== previousIndex.current) {
			setDirection(currentIndex > previousIndex.current ? 1 : -1);
			previousIndex.current = currentIndex;
		}
	}, [currentIndex, open]);

	return (
		<Dialog.Root open={open} onOpenChange={() => {}}>
			{open && current ? (
				<StageDialogContent
					dismissOnBackdrop={false}
					captionAlign="center"
					onOpenAutoFocus={(event) => event.preventDefault()}
					artwork={
						<>
							<Button
								variant="ghost"
								size="sm"
								className="fixed top-12 right-6 z-10 rounded-full bg-muted/70 px-3.5 backdrop-blur-sm"
								onClick={onSkip}
								data-testid="launch-tips-skip"
							>
								{labels.skip}
							</Button>
							<div className="w-[min(560px,calc(100vw-64px))]">
								<AnimatePresence mode="wait" initial={false}>
									<motion.div
										key={current.id}
										initial={{ opacity: 0, x: direction * 24 }}
										animate={{ opacity: 1, x: 0 }}
										exit={{ opacity: 0, x: direction * -24 }}
										transition={slideTransition}
									>
										{current.content}
									</motion.div>
								</AnimatePresence>
							</div>
						</>
					}
				>
					<Dialog.Title className="text-[20px] leading-snug font-semibold text-foreground">{title}</Dialog.Title>
					<Dialog.Description className="mt-2 text-[13px] leading-relaxed text-muted-foreground">
						{description}
					</Dialog.Description>

					<div className="mt-6 flex items-center gap-1.5" aria-hidden>
						{slides.map((slide, dotIndex) => {
							const active = dotIndex === currentIndex;
							const done = dotIndex < currentIndex;
							return (
								<span
									key={slide.id}
									className={cn(
										"block h-1.5 rounded-full transition-[width,background-color] duration-200 ease-out",
										active ? "w-5 bg-primary" : done ? "w-1.5 bg-primary/50" : "w-1.5 bg-muted-foreground/25",
									)}
								/>
							);
						})}
					</div>

					<div className="mt-6 flex items-center gap-2">
						{!isFirst && (
							<Button
								variant="outline"
								size="lg"
								className="flex-1 justify-center rounded-full"
								onClick={onBack}
								data-testid="launch-tips-back"
							>
								{labels.back}
							</Button>
						)}
						<Button
							variant="primary"
							size="lg"
							className="flex-1 justify-center rounded-full"
							onClick={onNext}
							data-testid="launch-tips-next"
						>
							{isLast ? labels.done : labels.next}
						</Button>
					</div>
				</StageDialogContent>
			) : null}
		</Dialog.Root>
	);
}
