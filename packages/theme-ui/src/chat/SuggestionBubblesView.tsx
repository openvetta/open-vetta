import { motion } from "motion/react";
import type { JSX } from "react";
import { cn } from "@vetta-org/ui";

export interface SuggestionBubblesViewProps {
	suggestions: readonly string[];
	/** 第一条此刻能用 Tab 填入输入框：高亮它并显示 Tab 键帽。 */
	tabHintVisible?: boolean;
	sendTooltip: string;
	onSend: (text: string) => void;
}

const BUBBLE_INITIAL = { opacity: 0, y: 6 };
const BUBBLE_ANIMATE = { opacity: 1, y: 0 };
const SOFT = { duration: 0.18, ease: [0.22, 0.61, 0.36, 1] as const };

/**
 * 输入预测建议：无边框的文字行，垂直排列 0-3 条。
 *
 * 入场保留柔和展开；清空（用户点击建议直发或发新消息）时立即卸载，不做 height -> 0 退场动画：
 * 它位于消息流页脚内，发送瞬间新用户消息与「正在回复」正在接入底部，若建议还留着 180ms 逐帧坍缩，
 * 会让消息流总高度先撑大再回缩，与发送锚点补偿打架导致肉眼可见的上下抖动。
 */
export function SuggestionBubblesView({
	suggestions,
	tabHintVisible = false,
	sendTooltip,
	onSend,
}: SuggestionBubblesViewProps): JSX.Element {
	if (suggestions.length === 0) {
		return <div className="mx-auto w-full max-w-3xl px-5" />;
	}

	return (
		<div className="mx-auto w-full max-w-3xl px-5">
			<div className="w-full">
				<motion.div
					key="suggestion-bubbles"
					initial={{ opacity: 0, height: 0 }}
					animate={{ opacity: 1, height: "auto" }}
					transition={SOFT}
					className="mt-1 flex flex-col items-start overflow-hidden pt-1.5 pb-2 pl-2"
				>
					{suggestions.map((s, i) => {
						const highlighted = tabHintVisible && i === 0;
						return (
							<motion.button
								key={`${i}-${s}`}
								type="button"
								initial={BUBBLE_INITIAL}
								animate={BUBBLE_ANIMATE}
								transition={{ ...SOFT, delay: i * 0.03 }}
								onClick={() => onSend(s)}
								title={sendTooltip}
								className={cn(
									"group flex h-7 max-w-full items-center gap-2.5 text-left text-[13px] transition-colors hover:text-foreground focus-visible:text-foreground",
									highlighted ? "text-foreground" : "text-muted-foreground",
								)}
							>
								<FollowUpArrow
									className={cn(
										"h-3.5 w-3.5 shrink-0 transition-colors group-hover:text-primary group-focus-visible:text-primary",
										highlighted ? "text-primary" : "text-muted-foreground/60",
									)}
								/>
								<span className="truncate">{s}</span>
								{highlighted && (
									<kbd className="ml-0.5 inline-flex h-[18px] shrink-0 items-center rounded-[5px] border border-foreground/15 px-1.5 font-sans text-[10.5px] leading-none text-muted-foreground">
										Tab
									</kbd>
								)}
							</motion.button>
						);
					})}
				</motion.div>
			</div>
		</div>
	);
}

function FollowUpArrow({ className }: { className: string }): JSX.Element {
	return (
		<svg
			aria-hidden="true"
			viewBox="0 0 24 24"
			fill="none"
			stroke="currentColor"
			strokeWidth={2}
			strokeLinecap="round"
			strokeLinejoin="round"
			className={className}
		>
			<path d="M4 5v6a4 4 0 0 0 4 4h12" />
			<path d="m15 10 5 5-5 5" />
		</svg>
	);
}
